import Anthropic from '@anthropic-ai/sdk';
import {
  buildResponseSchema,
  parseChatModelOutput,
  buildWalkthroughSchema,
  parseWalkthroughGenerationOutput,
  buildWalkthroughTurnSchema,
  parseWalkthroughTurnOutput,
  type ChatModelOutput,
  type WalkthroughGenerationOutput,
  type WalkthroughTurnOutput,
} from '@/lib/rag/prompt';
import type { ChatTurn, AttachedFile, TokenUsage } from './chat';

// Student chat, Claude side — paired with GPT-5.6 Terra on the OpenAI
// side (openai.ts); the student's model picker chooses between them
// directly (src/lib/llm/chat.ts). Separate file from src/lib/llm/openai.ts
// on purpose: ingestion/classification and embeddings stay on OpenAI
// (Anthropic has no embeddings product), so this is a genuinely
// different provider, not just a different model.
//
// Scrubbing/unscrubbing happens one level up, in chat.ts — that's the
// real chokepoint now that chat can route to either provider (CLAUDE.md
// invariant 3: "so scrubbing is enforced in one place," which means the
// one place both providers share, not duplicated per-provider).
export function createAnthropicClient() {
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
}

const MODEL = 'claude-sonnet-5';
// Delivery tier for an active problem walkthrough (Step 3.17) — never
// the student's primary chat model, only ever the cheap per-turn
// responder within the Claude family. See claude/implementation.md Step
// 3.17 for why the family (not a literal model swap) is what the
// student's picker actually controls here.
const WALKTHROUGH_TURN_MODEL = 'claude-haiku-4-5';

function toUsage(usage: Anthropic.Usage): TokenUsage {
  return { inputTokens: usage.input_tokens ?? 0, outputTokens: usage.output_tokens };
}

export async function anthropicChatComplete(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  file: AttachedFile | null = null
): Promise<{ output: ChatModelOutput; usage: TokenUsage }> {
  const client = createAnthropicClient();

  // Cache breakpoint on the last block of the most-recently-appended
  // turn — each new request then reuses the entire prior conversation
  // prefix from cache. The API is stateless (the full history has to be
  // resent every turn regardless), so this is what actually answers "how
  // do we avoid overdoing the input required": still sent, but billed at
  // ~10% for everything before the newest turn.
  const messages: Anthropic.MessageParam[] = history.map((turn, i) =>
    i === history.length - 1
      ? { role: turn.role, content: [{ type: 'text', text: turn.content, cache_control: { type: 'ephemeral' } }] }
      : { role: turn.role, content: turn.content }
  );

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

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    // The system prompt is identical across every student, every
    // conversation — the single highest-value cache target, reused
    // organization-wide, not just within one conversation.
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages,
    output_config: { format: { type: 'json_schema', schema: buildResponseSchema(includeTitle) } },
  });

  const textBlock = response.content.find((block): block is Anthropic.TextBlock => block.type === 'text');
  return { output: parseChatModelOutput(textBlock?.text ?? '{}'), usage: toUsage(response.usage) };
}

// One-time precompute for a cached problem walkthrough — Sonnet 5, no
// history/attachment (a single self-contained solve), run once per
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

// Per-turn delivery for an active walkthrough — Haiku 4.5 by default (the
// cheap responder within the Claude family), or Sonnet 5 when tier is
// 'escalation' — a turn the delivery model flagged as outside what it
// was given (onTrack: false) gets one real turn from the same model that
// solved the problem in the first place, still within the same schema
// (studentAttempted still gates step-advancement; onTrack is irrelevant
// at this tier and ignored by the caller). `system` is the behavioral
// prompt plus the walkthrough context (src/lib/chat/walkthrough.ts's
// buildWindowedContext for delivery, buildFullContext for escalation —
// no leak risk at escalation, since this is the model that generated it)
// concatenated by the caller.
export async function anthropicWalkthroughTurn(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  tier: 'delivery' | 'escalation' = 'delivery'
): Promise<{ output: WalkthroughTurnOutput; usage: TokenUsage }> {
  const client = createAnthropicClient();
  const messages: Anthropic.MessageParam[] = history.map((turn, i) =>
    i === history.length - 1
      ? { role: turn.role, content: [{ type: 'text', text: turn.content, cache_control: { type: 'ephemeral' } }] }
      : { role: turn.role, content: turn.content }
  );
  messages.push({ role: 'user', content: userContent });

  const response = await client.messages.create({
    model: tier === 'escalation' ? MODEL : WALKTHROUGH_TURN_MODEL,
    max_tokens: maxTokens,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages,
    output_config: { format: { type: 'json_schema', schema: buildWalkthroughTurnSchema(includeTitle) } },
  });
  const textBlock = response.content.find((block): block is Anthropic.TextBlock => block.type === 'text');
  return { output: parseWalkthroughTurnOutput(textBlock?.text ?? '{}'), usage: toUsage(response.usage) };
}
