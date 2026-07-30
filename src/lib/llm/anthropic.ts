import Anthropic from '@anthropic-ai/sdk';
import {
  buildTutorTurnSchema,
  parseTutorTurnOutput,
  buildOpenProblemTool,
  buildAdvanceStepTool,
  buildWalkthroughSchema,
  parseWalkthroughGenerationOutput,
  type TutorTurnOutput,
  type WalkthroughGenerationOutput,
} from '@/lib/rag/prompt';
import type { ChatTurn, AttachedFile, TokenUsage } from './chat';

// Student chat, Claude side. Cost refactor Phase 2 dropped GPT entirely
// as a chat provider (openai.ts is ingestion-only now) — this is the
// only place a student's message ever reaches a model.
//
// Scrubbing/unscrubbing happens one level up, in chat.ts — that's the
// real chokepoint (CLAUDE.md invariant 3).
export function createAnthropicClient() {
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
}

// Strong tier — walkthrough generation and escalation only. No longer
// used for ordinary chat (see ORDINARY_CHAT_MODEL below).
export const MODEL = 'claude-sonnet-5';
// Delivery tier for an active problem walkthrough — the cheap per-turn
// responder. Never solves fresh math itself; Sonnet already solved the
// problem once at generation time, so this model's ceiling barely
// matters here — it's presenting pre-computed content and comparing
// against a pre-computed checkpoint, not reasoning from scratch.
export const WALKTHROUGH_TURN_MODEL = 'claude-haiku-4-5';
// Ordinary chat's own delivery tier — a separate named constant from
// WALKTHROUGH_TURN_MODEL even though it's the same model today, since
// the two roles could diverge later (e.g. a different thinking budget,
// or a future model swap on only one of them). Unlike walkthrough
// delivery, this model has no pre-computed answer to lean on — it's
// doing real, live reasoning every turn — which is why it gets a
// thinking budget below and walkthrough delivery doesn't.
export const ORDINARY_CHAT_MODEL = 'claude-haiku-4-5';
// Haiku 4.5 predates adaptive thinking (that's 4.6+ only) — it only
// supports the older `type: 'enabled', budget_tokens: N` form, a fixed
// ceiling rather than a model-judged dial. Still not a flat forced
// spend: the model can and does stop short of the cap on easy turns,
// just without the newer generation's explicit self-scaling. Must stay
// strictly less than the maxTokens passed alongside it.
const ORDINARY_CHAT_THINKING_BUDGET = 3072;

function toUsage(usage: Anthropic.Usage): TokenUsage {
  return {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheCreationTokens: usage.cache_creation_input_tokens ?? 0,
  };
}

function sumUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
  };
}

// Cache breakpoint on the last turn of prior history — each new request
// then reuses the entire prior conversation prefix from cache. The API
// is stateless (the full history has to be resent every turn
// regardless), so this is what actually answers "how do we avoid
// overdoing the input required": still sent, but billed at ~10% for
// everything before the newest turn.
//
// Anthropic rejects cache_control on an empty text block outright (a
// real, previously-stored empty reply hit exactly this and broke every
// later turn in that session) — chatComplete/walkthroughDeliveryComplete
// now also guard against ever storing an empty reply in the first place
// (see chat.ts), but this stays defensive regardless of how an empty
// turn could end up in history.
function buildHistoryMessages(history: ChatTurn[]): Anthropic.MessageParam[] {
  return history.map((turn, i) =>
    i === history.length - 1 && turn.content.length > 0
      ? { role: turn.role, content: [{ type: 'text', text: turn.content, cache_control: { type: 'ephemeral' } }] }
      : { role: turn.role, content: turn.content }
  );
}

// Tools + output_config.format are fully compatible in one request
// (verified against current Anthropic docs at implementation time,
// resolving the plan's own flagged unknown) — the model calls tools
// normally (stop_reason: "tool_use"); once it stops calling tools, its
// final text response is constrained to the schema (stop_reason:
// "end_turn"). No forced "final answer" tool needed.

// A tool handler executes server-side (route.ts, via walkthrough.ts) and
// returns both the full tool_result content (fed back to the model) and
// a short summary (for chat_turn_trace only — never sent to the model).
export interface ToolExecutionResult {
  content: string;
  summary: string;
}

export interface ToolHandlers {
  openProblem: (problemNumber: number) => Promise<ToolExecutionResult>;
  advanceStep: (claimedResult: string | null) => Promise<ToolExecutionResult>;
}

export interface ToolCallRecord {
  name: 'open_problem' | 'advance_step';
  args: Record<string, unknown>;
  summary: string;
}

export interface ToolLoopResult {
  output: TutorTurnOutput;
  usage: TokenUsage;
  toolCalls: ToolCallRecord[];
}

// Bounds a single turn's tool round-trips — not a normal-case limit (a
// student demonstrating several steps at once might trigger 2-4
// advance_step calls plus one open_problem), just a backstop against a
// runaway loop.
const MAX_TOOL_ITERATIONS = 8;

const TOOLS: Anthropic.Tool[] = [
  buildOpenProblemTool() as unknown as Anthropic.Tool,
  buildAdvanceStepTool() as unknown as Anthropic.Tool,
];

// Shared by anthropicChatComplete and anthropicWalkthroughDelivery — the
// only difference between "ordinary chat" and "walkthrough delivery" is
// which model answers and what system prompt/context it's given; the
// tool-calling mechanics (open_problem/advance_step, both always
// available so a free-form problem reference can open a walkthrough
// mid-turn even from the no-walkthrough-active entry point) are
// identical, so this loop lives in exactly one place.
async function runToolLoop(
  client: Anthropic,
  model: string,
  system: string,
  initialMessages: Anthropic.MessageParam[],
  maxTokens: number,
  includeTitle: boolean,
  toolHandlers: ToolHandlers,
  thinkingBudget: number | null = null
): Promise<ToolLoopResult> {
  const messages = [...initialMessages];
  let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };
  const toolCalls: ToolCallRecord[] = [];

  for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
    const response = await client.messages.create({
      model,
      max_tokens: maxTokens,
      // The system prompt (+ TOOLS, which render first) is identical
      // across every student, every conversation — the single
      // highest-value cache target.
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
      tools: TOOLS,
      output_config: { format: { type: 'json_schema', schema: buildTutorTurnSchema(includeTitle) } },
      ...(thinkingBudget !== null
        ? { thinking: { type: 'enabled' as const, budget_tokens: thinkingBudget } }
        : {}),
    });
    usage = sumUsage(usage, toUsage(response.usage));

    if (response.stop_reason !== 'tool_use') {
      const textBlock = response.content.find((block): block is Anthropic.TextBlock => block.type === 'text');
      return { output: parseTutorTurnOutput(textBlock?.text ?? '{}'), usage, toolCalls };
    }

    // Preserve tool_use blocks exactly as returned before appending
    // results — required for the next turn to make sense of them.
    messages.push({ role: 'assistant', content: response.content });

    // Parallel tool use is the API default (one assistant message may
    // contain multiple tool_use blocks) — execute all of them, then
    // return every tool_result in a single user message, never split
    // across messages.
    const toolResultBlocks: Anthropic.ToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type !== 'tool_use') continue;
      const input = block.input as Record<string, unknown>;

      let result: ToolExecutionResult;
      if (block.name === 'open_problem') {
        const problemNumber = typeof input.problem_number === 'number' ? input.problem_number : NaN;
        result = await toolHandlers.openProblem(problemNumber);
        toolCalls.push({ name: 'open_problem', args: { problem_number: problemNumber }, summary: result.summary });
      } else if (block.name === 'advance_step') {
        const claimedResult = typeof input.claimed_result === 'string' ? input.claimed_result : null;
        result = await toolHandlers.advanceStep(claimedResult);
        toolCalls.push({ name: 'advance_step', args: { claimed_result: claimedResult }, summary: result.summary });
      } else {
        result = { content: 'Unknown tool.', summary: 'unknown tool called' };
      }

      toolResultBlocks.push({ type: 'tool_result', tool_use_id: block.id, content: result.content });
    }
    messages.push({ role: 'user', content: toolResultBlocks });
  }

  // Exceeded MAX_TOOL_ITERATIONS — a genuine edge case, not a normal
  // outcome. Fail safe with a plain reply rather than throwing the turn
  // away entirely.
  return {
    output: {
      reply: "Sorry, I'm having trouble with this one — could you try rephrasing?",
      onTopic: true,
      struggling: false,
      problemComplete: false,
      needsEscalation: false,
      resolvedStepIndex: null,
      topic: null,
      material: null,
    },
    usage,
    toolCalls,
  };
}

export async function anthropicChatComplete(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  toolHandlers: ToolHandlers,
  file: AttachedFile | null = null
): Promise<ToolLoopResult> {
  const client = createAnthropicClient();
  const messages: Anthropic.MessageParam[] = buildHistoryMessages(history);

  // A student's own ad hoc attachment (Step 3.13) — passed as native
  // document/image content on this one turn only, never Mathpix'd
  // (ephemeral and ungraded, not course material) and never part of
  // `history` on a later turn.
  if (file) {
    const data = file.buffer.toString('base64');
    const fileBlock: Anthropic.ContentBlockParam =
      file.mimeType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
        : {
            type: 'image',
            source: {
              type: 'base64',
              media_type: file.mimeType as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
              data,
            },
          };
    messages.push({ role: 'user', content: [fileBlock, { type: 'text', text: userContent }] });
  } else {
    messages.push({ role: 'user', content: userContent });
  }

  return runToolLoop(
    client,
    ORDINARY_CHAT_MODEL,
    system,
    messages,
    maxTokens,
    includeTitle,
    toolHandlers,
    ORDINARY_CHAT_THINKING_BUDGET
  );
}

// One-time precompute for a cached problem walkthrough — Sonnet 5, no
// history/attachment/tools (a single self-contained solve), run once per
// (material, problem number) ever and cached, not per student or turn.
export async function anthropicGenerateWalkthrough(
  instructions: string,
  maxTokens: number
): Promise<{ output: WalkthroughGenerationOutput; usage: TokenUsage }> {
  const client = createAnthropicClient();
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    messages: [{ role: 'user', content: instructions }],
    output_config: { format: { type: 'json_schema', schema: buildWalkthroughSchema() } },
  });
  const textBlock = response.content.find((block): block is Anthropic.TextBlock => block.type === 'text');
  return { output: parseWalkthroughGenerationOutput(textBlock?.text ?? '{}'), usage: toUsage(response.usage) };
}

// Per-turn delivery for an active walkthrough — Haiku 4.5 ONLY, the
// cheap responder. A turn this model flags as outside what it was given
// (needsEscalation: true) goes to anthropicWalkthroughEscalation below
// for the actual math, then comes back here a second time (new guidance
// folded into `system` by the caller) so the student-facing voice stays
// consistently Haiku's, regardless of which model solved the gap.
export async function anthropicWalkthroughDelivery(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  toolHandlers: ToolHandlers
): Promise<ToolLoopResult> {
  const client = createAnthropicClient();
  const messages: Anthropic.MessageParam[] = buildHistoryMessages(history);
  messages.push({ role: 'user', content: userContent });

  return runToolLoop(client, WALKTHROUGH_TURN_MODEL, system, messages, maxTokens, includeTitle, toolHandlers);
}

// Escalation for a turn the delivery model (Haiku) couldn't handle —
// Sonnet 5, consulted for the math/reasoning only, never the student-
// facing reply (see walkthrough-escalation.ts). Plain text, no schema,
// no history: a single self-contained "work this out" call, not a
// conversational turn — Haiku is what actually talks to the student,
// both before and after this call.
//
// This carries the single largest static payload in the walkthrough
// system (the entire worked solution + a fresh RAG pull, re-sent from
// scratch on every escalation) — cached the same way the other calls
// already are, not sent as a plain string, so a class hitting the same
// problem's escalation repeatedly reuses the cached prefix instead of
// paying full price every time.
export async function anthropicWalkthroughEscalation(
  system: string,
  userContent: string,
  maxTokens: number
): Promise<{ output: string; usage: TokenUsage }> {
  const client = createAnthropicClient();
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: userContent }],
  });
  const textBlock = response.content.find((block): block is Anthropic.TextBlock => block.type === 'text');
  return { output: textBlock?.text ?? '', usage: toUsage(response.usage) };
}
