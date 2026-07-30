import { scrubNames, unscrubNames, buildScrubInstructions, type NameFields } from '@/lib/scrub/names';
import type { WalkthroughStep } from '@/lib/rag/prompt';
import {
  anthropicChatComplete,
  anthropicGenerateWalkthrough,
  anthropicWalkthroughDelivery,
  anthropicWalkthroughEscalation,
  MODEL as ANTHROPIC_MODEL,
  WALKTHROUGH_TURN_MODEL as ANTHROPIC_WALKTHROUGH_MODEL,
  ORDINARY_CHAT_MODEL,
  type ToolHandlers,
  type ToolCallRecord,
} from './anthropic';
import { logLlmUsage } from './usage';

export type { ToolHandlers, ToolCallRecord };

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
// it into the prompt. Only PDF/image go through as native document/
// image content (anthropic.ts).
const TEXT_FILE_TYPES = new Set(['text/plain', 'text/markdown']);

// Backstop against a runaway/unbounded response, not a normal-case limit
// — real replies have been a fraction of this. Bumped from 4096 to give
// headroom above ORDINARY_CHAT_THINKING_BUDGET (anthropic.ts) — thinking
// tokens and the visible reply both count against this ceiling, and
// budget_tokens must stay strictly less than it.
const MAX_OUTPUT_TOKENS = 8192;
// A full multi-step worked solution with real per-step guidance prose
// (Step 3.17) is a one-time, cost-justified call — more headroom than a
// single conversational reply needs. Escalation shares this cap — its
// output is smaller in practice but there's no reason to give it a
// separate, tighter one.
const MAX_WALKTHROUGH_TOKENS = 8192;

// Ordinary chat and walkthrough delivery replay history on every turn
// (AUDIT.md §5 — the one structural, unbounded cost driver for a long
// session). A plain sliding window (`history.slice(-N)`) would fix the
// token growth but break Anthropic's prompt cache on every single turn:
// the cache matches an exact prefix, and a moving window changes where
// that prefix starts on every turn, so it would never hit — trading an
// unbounded-but-cached cost for a bounded-but-always-uncached one, which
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
// bubble) and actively breaks the next turn: Anthropic rejects a
// prompt-cache marker on an empty text block outright, and that marker
// lands on whichever turn is most recent in history — so one stored
// empty reply permanently breaks every later turn in that session until
// something clears it. Every reply-returning path funnels through this
// before it's ever stored or shown.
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
  struggling: boolean;
  problemComplete: boolean;
  needsEscalation: boolean;
  resolvedStepIndex: number | null;
  topic: string | null;
  materialId: string | null;
  problemLabel: string | null;
  title: string | null;
  usage: TokenUsage;
  toolCalls: ToolCallRecord[];
}

// The real scrub chokepoint (CLAUDE.md invariant 3) — every model call
// routes through here, which reduces anthropic.ts to "take already-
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
  attachedFile: AttachedFile | null = null,
  sessionId: string | null = null
): Promise<TutorTurnResult> {
  const scrubbedInput = scrubNames(userContent, names);
  const system = `${systemPrompt}\n\n${buildScrubInstructions()}`;

  // Text files are handled generically here, once — no encoding needed,
  // just inline it as a labeled block. PDF/image still need to go
  // through as native provider content, so those are the only case
  // passed down.
  let finalInput = scrubbedInput;
  let providerFile: AttachedFile | null = null;
  if (attachedFile) {
    if (TEXT_FILE_TYPES.has(attachedFile.mimeType)) {
      finalInput = `${scrubbedInput}\n\n=== Attached file: ${attachedFile.name} ===\n\n${attachedFile.buffer.toString('utf-8')}`;
    } else {
      providerFile = attachedFile;
    }
  }

  const windowedHistory = windowHistory(history);
  const { output, usage, toolCalls } = await anthropicChatComplete(
    system,
    finalInput,
    windowedHistory,
    MAX_OUTPUT_TOKENS,
    includeTitle,
    toolHandlers,
    providerFile
  );
  void logLlmUsage('chatComplete', 'anthropic', ORDINARY_CHAT_MODEL, sessionId, usage);

  const { materialId, problemLabel } = resolveMaterialReference(output.material, validMaterials);

  return {
    reply: nonEmptyReply(unscrubNames(output.reply, names)),
    onTopic: output.onTopic,
    struggling: output.struggling,
    problemComplete: output.problemComplete,
    needsEscalation: output.needsEscalation,
    resolvedStepIndex: output.resolvedStepIndex,
    topic: output.topic,
    materialId,
    problemLabel,
    title: output.title ?? null,
    usage,
    toolCalls,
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
// Always Sonnet (cost refactor Phase 1/2) — no provider-family parameter
// anymore, since there's only one provider left.
export async function generateWalkthroughComplete(instructions: string): Promise<WalkthroughGenerationResult> {
  const { output, usage } = await anthropicGenerateWalkthrough(instructions, MAX_WALKTHROUGH_TOKENS);
  // No session in scope — this is a one-time, class-wide precompute, not
  // tied to any one student's conversation.
  void logLlmUsage('generateWalkthroughComplete', 'anthropic', ANTHROPIC_MODEL, null, usage);
  return { steps: output.steps, usage };
}

// Per-turn delivery for an active walkthrough (Haiku ONLY — see
// walkthrough-delivery.ts) — this is still a live student turn, so it
// goes through the same scrub chokepoint chatComplete does. Called twice
// on an escalated turn (route.ts): once, flags needsEscalation: true; a
// second time, after walkthroughEscalationComplete below has worked out
// the gap, with that guidance folded into systemPrompt by the caller —
// so the student-facing voice is always this function's, never the
// escalation model's raw output.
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
  const { output, usage, toolCalls } = await anthropicWalkthroughDelivery(
    system,
    scrubbedInput,
    windowedHistory,
    MAX_OUTPUT_TOKENS,
    includeTitle,
    toolHandlers
  );
  void logLlmUsage('walkthroughDeliveryComplete', 'anthropic', ANTHROPIC_WALKTHROUGH_MODEL, sessionId, usage);

  return {
    reply: nonEmptyReply(unscrubNames(output.reply, names)),
    onTopic: output.onTopic,
    struggling: output.struggling,
    problemComplete: output.problemComplete,
    needsEscalation: output.needsEscalation,
    resolvedStepIndex: output.resolvedStepIndex,
    topic: output.topic,
    materialId: null,
    problemLabel: null,
    title: output.title ?? null,
    usage,
    toolCalls,
  };
}

export interface WalkthroughEscalationResult {
  work: string;
  usage: TokenUsage;
}

// Escalation for a turn the delivery model couldn't handle (Sonnet
// ONLY — see walkthrough-escalation.ts). Still scrubbed before leaving
// the server — the student's actual stuck question/work is real user
// content, even though the output is never shown to them directly
// (CLAUDE.md invariant 3 applies to every outbound call, not just ones
// whose output the student sees). Deliberately NOT unscrubbed here: the
// placeholder tokens stay intact as this flows into the follow-up
// walkthroughDeliveryComplete call, which does the one unscrub that
// matters, on whatever text actually reaches the student.
export async function walkthroughEscalationComplete(
  systemPrompt: string,
  userContent: string,
  names: NameFields,
  sessionId: string | null = null
): Promise<WalkthroughEscalationResult> {
  const scrubbedInput = scrubNames(userContent, names);
  const system = `${systemPrompt}\n\n${buildScrubInstructions()}`;

  const { output, usage } = await anthropicWalkthroughEscalation(system, scrubbedInput, MAX_WALKTHROUGH_TOKENS);
  void logLlmUsage('walkthroughEscalationComplete', 'anthropic', ANTHROPIC_MODEL, sessionId, usage);

  return { work: output, usage };
}
