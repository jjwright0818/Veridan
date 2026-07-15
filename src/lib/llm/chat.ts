import { scrubNames, unscrubNames, buildScrubInstructions, type NameFields } from '@/lib/scrub/names';
import type { WalkthroughStep } from '@/lib/rag/prompt';
import { anthropicChatComplete, anthropicGenerateWalkthrough, anthropicWalkthroughTurn } from './anthropic';
import { openaiChatComplete, openaiGenerateWalkthrough, openaiWalkthroughTurn } from './openai';

// Two real, student-selectable models (2026-07-10) — Claude Sonnet 5 and
// GPT-5.6 Terra, chosen directly by the picker in Composer.tsx, not an
// automatic cheap/escalate heuristic. 'notes-only' is a third value on
// the picker's ModelId type but never reaches this function — the route
// short-circuits to buildNotesOnlyReply before any model call.
export type ChatModelId = 'claude' | 'gpt4';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

// Real token counts from the provider's own response — used to record
// actual spend against the per-IP rate limit (src/lib/chat/rateLimit.ts),
// not a request-count proxy.
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatCompleteResult {
  reply: string;
  topic: string | null;
  struggling: boolean;
  materialId: string | null;
  problemLabel: string | null;
  title: string | null;
  usage: TokenUsage;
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
// image content, one per provider (anthropic.ts / openai.ts).
const TEXT_FILE_TYPES = new Set(['text/plain', 'text/markdown']);

// Backstop against a runaway/unbounded response, not a normal-case limit
// — real replies have been a fraction of this.
const MAX_OUTPUT_TOKENS = 4096;
// A full multi-step worked solution with real per-step guidance prose
// (Step 3.17) is a one-time, cost-justified call — more headroom than a
// single conversational reply needs.
const MAX_WALKTHROUGH_TOKENS = 8192;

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

// The real scrub chokepoint (CLAUDE.md invariant 3) now that chat can
// route to either of two providers — scrubbing lived inside each
// provider's own chatComplete before this, which meant duplicating it
// per-provider. One scrub/unscrub here instead, with each provider file
// reduced to "take already-scrubbed text (+ already-scrubbed history),
// make the API call, return structured output" — so a future third
// provider can't add itself without going through this same scrub step.
//
// `history` is already-scrubbed prior turns for this session (stored
// that way — see the chat_messages migration), so no re-scrubbing is
// needed there, only on the newest turn.
export async function chatComplete(
  systemPrompt: string,
  userContent: string,
  names: NameFields,
  model: ChatModelId,
  history: ChatTurn[],
  validMaterials: { id: string; name: string }[],
  includeTitle: boolean,
  attachedFile: AttachedFile | null = null
): Promise<ChatCompleteResult> {
  const scrubbedInput = scrubNames(userContent, names);
  const system = `${systemPrompt}\n\n${buildScrubInstructions()}`;

  // Text files are handled generically here, once, rather than in both
  // provider files — no encoding needed, just inline it as a labeled
  // block. PDF/image still need to go through as native provider
  // content, so those are the only case passed down.
  let finalInput = scrubbedInput;
  let providerFile: AttachedFile | null = null;
  if (attachedFile) {
    if (TEXT_FILE_TYPES.has(attachedFile.mimeType)) {
      finalInput = `${scrubbedInput}\n\n=== Attached file: ${attachedFile.name} ===\n\n${attachedFile.buffer.toString('utf-8')}`;
    } else {
      providerFile = attachedFile;
    }
  }

  const { output, usage } =
    model === 'claude'
      ? await anthropicChatComplete(system, finalInput, history, MAX_OUTPUT_TOKENS, includeTitle, providerFile)
      : await openaiChatComplete(system, finalInput, history, MAX_OUTPUT_TOKENS, includeTitle, providerFile);

  const { materialId, problemLabel } = resolveMaterialReference(output.material, validMaterials);

  return {
    reply: unscrubNames(output.reply, names),
    topic: output.topic,
    struggling: output.struggling,
    materialId,
    problemLabel,
    title: output.title ?? null,
    usage,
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
export async function generateWalkthroughComplete(
  instructions: string,
  providerFamily: ChatModelId
): Promise<WalkthroughGenerationResult> {
  const { output, usage } =
    providerFamily === 'claude'
      ? await anthropicGenerateWalkthrough(instructions, MAX_WALKTHROUGH_TOKENS)
      : await openaiGenerateWalkthrough(instructions, MAX_WALKTHROUGH_TOKENS);
  return { steps: output.steps, usage };
}

export interface WalkthroughTurnResult {
  reply: string;
  onTrack: boolean;
  studentAttempted: boolean;
  topic: string | null;
  struggling: boolean;
  title: string | null;
  usage: TokenUsage;
}

// Per-turn delivery for an active walkthrough (Haiku / Luna) — this is
// still a live student turn, so it goes through the same scrub
// chokepoint chatComplete does, not a shortcut around it (CLAUDE.md
// invariant 3: every model call routes through src/lib/llm/). materialId/
// problemLabel are deliberately not resolved here the way chatComplete
// does — they're already known from the active walkthrough this turn
// belongs to, not something to re-derive from a model's self-report.
export async function walkthroughTurnComplete(
  systemPrompt: string,
  userContent: string,
  names: NameFields,
  providerFamily: ChatModelId,
  history: ChatTurn[],
  includeTitle: boolean,
  tier: 'delivery' | 'escalation' = 'delivery'
): Promise<WalkthroughTurnResult> {
  const scrubbedInput = scrubNames(userContent, names);
  const system = `${systemPrompt}\n\n${buildScrubInstructions()}`;

  const { output, usage } =
    providerFamily === 'claude'
      ? await anthropicWalkthroughTurn(system, scrubbedInput, history, MAX_OUTPUT_TOKENS, includeTitle, tier)
      : await openaiWalkthroughTurn(system, scrubbedInput, history, MAX_OUTPUT_TOKENS, includeTitle, tier);

  return {
    reply: unscrubNames(output.reply, names),
    onTrack: output.onTrack,
    studentAttempted: output.studentAttempted,
    topic: output.topic,
    struggling: output.struggling,
    title: output.title ?? null,
    usage,
  };
}
