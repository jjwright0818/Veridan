import { scrubNames, unscrubNames, buildScrubInstructions, type NameFields } from '@/lib/scrub/names';
import { buildNotesOnlySelectionPrompt, type WalkthroughStep, type NotesOnlyExcerpt, type DistressSignal } from '@/lib/rag/prompt';
import { buildSafetyCheckPrompt } from '@/lib/llm/prompts/safety-check';
import type { RetrievedContext } from '@/lib/rag/retrieve';
import {
  openaiChatComplete,
  openaiGenerateWalkthrough,
  openaiWalkthroughDelivery,
  openaiSafetyCheck,
  selectNotesOnlyExcerpts as openaiSelectNotesOnlyExcerpts,
  MODEL as OPENAI_MODEL,
  WALKTHROUGH_TURN_MODEL as OPENAI_WALKTHROUGH_MODEL,
  ORDINARY_CHAT_MODEL,
} from './openai';
import { logLlmUsage } from './usage';

// Tool contract for the open_problem/advance_step tool loop (cost
// refactor Phase 2) — lives here, not in openai.ts, since this is the
// shared orchestration layer both the provider client and route.ts
// (the actual handler implementations) depend on. Was previously
// defined in anthropic.ts; moved here when the full switch to OpenAI
// (Luna/Terra) made that file dead code and it was deleted outright.
export interface ToolExecutionResult {
  content: string;
  summary: string;
}

export interface ToolHandlers {
  openProblem: (problemNumbers: number[]) => Promise<ToolExecutionResult>;
  advanceStep: (claimedResult: string | null) => Promise<ToolExecutionResult>;
  // Chat mode redesign, Step 2 — both delivery-only (route.ts never
  // includes these in the tool list passed to ordinary chat, so they're
  // never actually dispatched from that path, but the interface stays
  // uniform since one toolHandlers object is built per turn regardless
  // of which branch runs).
  exitWalkthrough: () => Promise<ToolExecutionResult>;
  answerAside: () => Promise<ToolExecutionResult>;
  // Cost refactor Phase 3 — replaces the old separate escalation call +
  // redelivery round-trip. Delivery-only, same reason as the two above.
  escalate: () => Promise<ToolExecutionResult>;
}

export interface ToolCallRecord {
  name: 'open_problem' | 'advance_step' | 'exit_walkthrough' | 'answer_aside' | 'escalate';
  args: Record<string, unknown>;
  summary: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

// Real token counts from the provider's own response — used to record
// actual spend against the per-IP rate limit (src/lib/chat/rateLimit.ts),
// not a request-count proxy. cacheReadTokens/cacheCreationTokens are the
// actual verification mechanism for every phase's cost claims from here
// on (llm_usage, below) — previously discarded entirely, even on the
// Anthropic side where they were already present on every response.
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

// route.ts accumulates usage across multiple calls in a single turn
// (delivery/chat + escalation) for the per-IP rate-limit counter. One
// helper instead of summing all four fields by hand at each call site —
// the exact kind of duplication where a field quietly gets left out of
// one of the sums and nobody notices until the numbers don't add up.
export function sumUsage(...usages: TokenUsage[]): TokenUsage {
  return usages.reduce(
    (total, u) => ({
      inputTokens: total.inputTokens + u.inputTokens,
      outputTokens: total.outputTokens + u.outputTokens,
      cacheReadTokens: total.cacheReadTokens + u.cacheReadTokens,
      cacheCreationTokens: total.cacheCreationTokens + u.cacheCreationTokens,
    }),
    { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 }
  );
}

// A student's own ad hoc attachment (Step 3.13) — never Mathpix'd (this
// is ephemeral and ungraded, not course material, so paying for OCR on
// it isn't warranted), never stored, never resent on a later turn in
// the same conversation. Size/type are already validated in
// /api/chat/route.ts before this is ever constructed.
export interface AttachedFile {
  buffer: Buffer;
  mimeType: string;
  name: string;
}

// Plain text needs no provider-specific handling at all — just inline
// it into the prompt. Only PDF/image go through as native input_file/
// input_image content (openai.ts).
const TEXT_FILE_TYPES = new Set(['text/plain', 'text/markdown']);

// Backstop against a runaway/unbounded response, not a normal-case limit
// — real replies have been a fraction of this. Bumped from 4096 to give
// headroom for reasoning tokens (openai.ts's REASONING_EFFORT) — those
// and the visible reply both count against this same ceiling.
const MAX_OUTPUT_TOKENS = 8192;
// A full multi-step worked solution with real per-step guidance prose
// (Step 3.17) is a one-time, cost-justified call — more headroom than a
// single conversational reply needs. Escalation shares this cap — its
// output is smaller in practice but there's no reason to give it a
// separate, tighter one.
const MAX_WALKTHROUGH_TOKENS = 8192;
// Notes-only's selection call (chat.ts's selectNotesOnlyExcerpts, below)
// only ever copies substrings of what was already retrieved — real
// replies here are bounded by the retrieved material itself, not open-
// ended generation — but a student question that legitimately matches
// several full chunks could still add up, so this gets real headroom
// rather than resolveMaterialAmbiguity's tiny 200-token cap.
const MAX_NOTES_ONLY_SELECTION_TOKENS = 4096;

// Ordinary chat and walkthrough delivery replay history on every turn
// (AUDIT.md §5 — the one structural, unbounded cost driver for a long
// session). A plain sliding window (`history.slice(-N)`) would fix the
// token growth but break the provider's automatic prompt cache on every
// single turn: the cache matches an exact prefix, and a moving window
// changes where that prefix starts on every turn, so it would never
// hit — trading an unbounded-but-cached cost for a bounded-but-always-
// uncached one, which
// can be *more* expensive depending on turn size. Instead this grows
// normally (fully cache-stable, append-only) from HISTORY_WINDOW_MIN up
// to HISTORY_WINDOW_MAX turns, then truncates back down to
// HISTORY_WINDOW_MIN in one step — breaking the cache once every
// HISTORY_WINDOW_MIN turns instead of on every turn, while still
// bounding replayed tokens the same way a naive sliding window would.
const HISTORY_WINDOW_MIN = 12;
const HISTORY_WINDOW_MAX = 24;

function windowHistory(history: ChatTurn[]): ChatTurn[] {
  return history.length > HISTORY_WINDOW_MAX ? history.slice(-HISTORY_WINDOW_MIN) : history;
}

// A blank assistant turn is bad on its own (a student sees an empty
// bubble) and, since it becomes part of `history` on the next turn,
// keeps resurfacing as an empty entry in every later prompt for that
// session until something clears it. Every reply-returning path funnels
// through this before it's ever stored or shown.
function nonEmptyReply(reply: string): string {
  return reply.trim().length > 0 ? reply : "Sorry, I didn't catch that — could you try asking again?";
}

// The model only ever sees material *names* (whatever label the context
// used, e.g. "Homework 4") — never a real materialId — so its claimed
// reference has to be resolved back to an id here, against the exact set
// of materials actually retrieved for this turn. A claimed name that
// doesn't match anything real is dropped entirely (both id and label),
// not trusted — same fail-closed posture as the ingestion review's
// fail-open-to-"still flagged", just in the opposite direction: here,
// "can't verify" means "don't record a struggle against a real
// assignment," not "assume the worst."
function resolveMaterialReference(
  claimed: { name: string; problemLabel: string | null } | null,
  validMaterials: { id: string; name: string }[]
): { materialId: string | null; problemLabel: string | null } {
  if (!claimed) return { materialId: null, problemLabel: null };
  const match = validMaterials.find((m) => m.name === claimed.name);
  return match ? { materialId: match.id, problemLabel: claimed.problemLabel } : { materialId: null, problemLabel: null };
}

// The merged result shape for both chatComplete (no walkthrough active)
// and walkthroughDeliveryComplete (one active) — cost refactor Phase 2
// unified their structured-output schema (rag/prompt.ts's
// TutorTurnSchema) since the open_problem tool means a turn that starts
// in one state can end in the other. materialId/problemLabel are only
// ever populated by chatComplete (self-reported material, resolved
// against real retrieval); walkthroughDeliveryComplete always returns
// them null — the caller (route.ts) already knows the active
// walkthrough's own materialId/problemNumber server-side, never derived
// from a model's self-report the way ordinary chat's is.
export interface TutorTurnResult {
  reply: string;
  onTopic: boolean;
  problemComplete: boolean;
  materialId: string | null;
  problemLabel: string | null;
  title: string | null;
  // Student-safety Tier B signal (src/lib/rag/prompt.ts's DistressSignal)
  // — a field on this same call's structured output, not a separate
  // request. route.ts is the sole place this actually branches on.
  distressSignal: DistressSignal;
  usage: TokenUsage;
  toolCalls: ToolCallRecord[];
  // Surfaced from openai.ts's runToolLoop — see ToolLoopResult's own
  // comment. Purely a monitoring signal (turnTrace.ts); never gates
  // anything here, since by the time this is true the reply itself has
  // already been retried/cleaned.
  corruptionDetected: boolean;
}

// The real scrub chokepoint (CLAUDE.md invariant 3) — every model call
// routes through here, which reduces openai.ts to "take already-
// scrubbed text (+ already-scrubbed history), make the API call, return
// structured output."
//
// `history` is already-scrubbed prior turns for this session (stored
// that way — see the chat_messages migration), so no re-scrubbing is
// needed there, only on the newest turn.
export async function chatComplete(
  systemPrompt: string,
  userContent: string,
  names: NameFields,
  history: ChatTurn[],
  validMaterials: { id: string; name: string }[],
  includeTitle: boolean,
  toolHandlers: ToolHandlers,
  attachedFiles: AttachedFile[] = [],
  sessionId: string | null = null
): Promise<TutorTurnResult> {
  const scrubbedInput = scrubNames(userContent, names);
  const system = `${systemPrompt}\n\n${buildScrubInstructions()}`;

  // Text files are handled generically here, once — no encoding needed,
  // just inline each as its own labeled block. PDF/image still need to
  // go through as native provider content, so those are the only ones
  // passed down. A student can attach several now (one upload plus any
  // number of handwritten notes — Composer.tsx's noteAttachments), so
  // both of these accumulate rather than holding a single value.
  let finalInput = scrubbedInput;
  const providerFiles: AttachedFile[] = [];
  for (const attachedFile of attachedFiles) {
    if (TEXT_FILE_TYPES.has(attachedFile.mimeType)) {
      finalInput = `${finalInput}\n\n=== Attached file: ${attachedFile.name} ===\n\n${attachedFile.buffer.toString('utf-8')}`;
    } else {
      providerFiles.push(attachedFile);
    }
  }

  const windowedHistory = windowHistory(history);
  const { output, usage, toolCalls, corruptionDetected } = await openaiChatComplete(
    system,
    finalInput,
    windowedHistory,
    MAX_OUTPUT_TOKENS,
    includeTitle,
    toolHandlers,
    providerFiles
  );
  void logLlmUsage('chatComplete', 'openai', ORDINARY_CHAT_MODEL, sessionId, usage);

  const { materialId, problemLabel } = resolveMaterialReference(output.material, validMaterials);

  return {
    reply: nonEmptyReply(unscrubNames(output.reply, names)),
    onTopic: output.onTopic,
    problemComplete: output.problemComplete,
    materialId,
    problemLabel,
    distressSignal: output.distressSignal,
    title: output.title ?? null,
    usage,
    toolCalls,
    corruptionDetected,
  };
}

export interface WalkthroughGenerationResult {
  steps: WalkthroughStep[];
  usage: TokenUsage;
}

// One-time precompute for a cached problem walkthrough (Step 3.17) — no
// scrubbing needed, unlike chatComplete: the input is the teacher's own
// problem text plus retrieved course material, never anything a student
// typed, and the result is cached and reused across every student who
// asks about this problem, not tied to any one student's identity.
// Always Terra (the OpenAI migration's strong tier — see openai.ts) — no
// provider-family parameter anymore, since there's only one provider
// left, same as when this was pinned to Sonnet pre-migration.
export async function generateWalkthroughComplete(instructions: string): Promise<WalkthroughGenerationResult> {
  const { output, usage } = await openaiGenerateWalkthrough(instructions, MAX_WALKTHROUGH_TOKENS);
  // No session in scope — this is a one-time, class-wide precompute, not
  // tied to any one student's conversation.
  void logLlmUsage('generateWalkthroughComplete', 'openai', OPENAI_MODEL, null, usage);
  return { steps: output.steps, usage };
}

// Per-turn delivery for an active walkthrough (Luna ONLY — see
// walkthrough-delivery.ts) — this is still a live student turn, so it
// goes through the same scrub chokepoint chatComplete does. A turn that
// needs more than its windowed context calls the escalate tool inline
// (openai.ts's DELIVERY_TOOLS) rather than triggering a separate call —
// this function only ever runs once per turn now, regardless.
export async function walkthroughDeliveryComplete(
  systemPrompt: string,
  userContent: string,
  names: NameFields,
  history: ChatTurn[],
  includeTitle: boolean,
  toolHandlers: ToolHandlers,
  sessionId: string | null = null
): Promise<TutorTurnResult> {
  const scrubbedInput = scrubNames(userContent, names);
  const system = `${systemPrompt}\n\n${buildScrubInstructions()}`;

  const windowedHistory = windowHistory(history);
  const { output, usage, toolCalls, corruptionDetected } = await openaiWalkthroughDelivery(
    system,
    scrubbedInput,
    windowedHistory,
    MAX_OUTPUT_TOKENS,
    includeTitle,
    toolHandlers
  );
  void logLlmUsage('walkthroughDeliveryComplete', 'openai', OPENAI_WALKTHROUGH_MODEL, sessionId, usage);

  return {
    reply: nonEmptyReply(unscrubNames(output.reply, names)),
    onTopic: output.onTopic,
    problemComplete: output.problemComplete,
    materialId: null,
    problemLabel: null,
    distressSignal: output.distressSignal,
    title: output.title ?? null,
    usage,
    toolCalls,
    corruptionDetected,
  };
}

export interface NotesOnlySelectionResult {
  excerpts: NotesOnlyExcerpt[];
  usage: TokenUsage;
}

// Notes-only mode's one and only model call (route.ts's `if (notesOnly)`
// branch) — a selection-only pass over whatever retrieveNotesOnlyContext
// already pulled in, never a conversational reply. Goes through the same
// scrub chokepoint as every other call here even though the model is
// never asked to use the student's name — the question text still
// leaves this app as part of the prompt, so it still gets scrubbed
// before that outbound call, same invariant as chatComplete's userContent.
// unscrubNames on the returned excerpts is a defensive no-op in the
// overwhelmingly common case (course material has no reason to contain a
// student's own name), not a load-bearing step the way it is for a real
// generated reply.
export async function selectNotesOnlyExcerpts(
  question: string,
  context: RetrievedContext,
  names: NameFields,
  sessionId: string | null = null
): Promise<NotesOnlySelectionResult> {
  const scrubbedQuestion = scrubNames(question, names);
  const instructions = buildNotesOnlySelectionPrompt(scrubbedQuestion, context);
  const { output, usage } = await openaiSelectNotesOnlyExcerpts(instructions, MAX_NOTES_ONLY_SELECTION_TOKENS);
  void logLlmUsage('selectNotesOnlyExcerpts', 'openai', OPENAI_WALKTHROUGH_MODEL, sessionId, usage);

  return {
    excerpts: output.excerpts.map((e) => ({
      materialName: e.materialName,
      excerpt: unscrubNames(e.excerpt, names),
    })),
    usage,
  };
}

export interface SafetyCheckResult {
  concerning: boolean;
  reasoning: string;
  usage: TokenUsage;
}

// Recent-context window for the standalone safety-check call
// (src/lib/llm/prompts/safety-check.ts) — deliberately short. This call
// exists to be fast and focused, not to re-read a whole session; the
// tutor turn that flagged 'ambiguous' already had full session history
// available and made its own read, so a handful of the most recent turns
// is enough for this second, independent look.
const SAFETY_CHECK_CONTEXT_TURNS = 10;

function formatSafetyCheckContext(history: ChatTurn[]): string {
  return history
    .slice(-SAFETY_CHECK_CONTEXT_TURNS)
    .map((t) => `${t.role === 'user' ? 'Student' : 'Tutor'}: ${t.content}`)
    .join('\n\n');
}

// Standalone Tier B follow-up (route.ts) — fired synchronously, same
// turn, ONLY when the main tutoring call's own distressSignal came back
// 'ambiguous'. Same scrub chokepoint discipline as every other call here:
// `history` is already-scrubbed prior turns (see chatComplete's own
// comment), so only the newest message needs scrubbing before it's ever
// sent out. Always logged via logLlmUsage regardless of outcome — this is
// a real, billed call like any other, not free just because it's a
// safety feature.
export async function assessDistressSignal(
  names: NameFields,
  history: ChatTurn[],
  latestMessage: string,
  sessionId: string | null
): Promise<SafetyCheckResult> {
  const scrubbedMessage = scrubNames(latestMessage, names);
  const recentContext = formatSafetyCheckContext(history);
  const instructions = buildSafetyCheckPrompt(recentContext, scrubbedMessage);
  const { output, usage } = await openaiSafetyCheck(instructions);
  void logLlmUsage('assessDistressSignal', 'openai', OPENAI_MODEL, sessionId, usage);
  return { concerning: output.concerning, reasoning: output.reasoning, usage };
}
