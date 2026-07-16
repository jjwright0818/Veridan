import OpenAI from 'openai';
import { buildClassifyAndReviewPrompt } from './prompts/classify-and-review';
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

// Ingestion-only OpenAI client — separate API key from the student-chat
// model (see .env.example), for usage attribution and blast-radius
// reasons, not a functional requirement.
export function createOpenAIClient() {
  return new OpenAI({ apiKey: process.env.OPENAI_INGESTION_API_KEY! });
}

// Separate client + key for the chat (Terra) path — same reasoning as
// above, kept as two distinct keys rather than reusing the ingestion one.
function createOpenAIChatClient() {
  return new OpenAI({ apiKey: process.env.OPENAI_CHAT_API_KEY! });
}

// Runs once per upload, not per chat message — mini tier is plenty and
// meaningfully cheaper than full-size models for a one-time job.
const EXTRACT_MODEL = 'gpt-5.4-mini';
const EMBED_MODEL = 'text-embedding-3-small';

// Student chat, GPT side (2026-07-10) — paired with Sonnet 5 on the
// Anthropic side (anthropic.ts); the student's model picker chooses
// between them directly (src/lib/llm/chat.ts). `xhigh` reasoning effort
// for the same reason it mattered for Luna (Step 3.6): every gpt-5.6
// model defaults to `medium` effort unless told otherwise, and Artificial
// Analysis's published Terra benchmark (Intelligence Index 55) was the
// top-effort config, not the default — omitting this would quietly run
// Terra below the capability its benchmark number implies.
const CHAT_MODEL = 'gpt-5.6-terra';
// Delivery tier for an active problem walkthrough (Step 3.17) — the
// cheap responder within the GPT family, paired with WALKTHROUGH_TURN_MODEL
// on the Anthropic side (anthropic.ts's claude-haiku-4-5). Never the
// student's primary chat model. Carried-over, still-open caveat from
// Step 3.6/3.7: Luna's hallucination/reliability behavior was never
// independently validated in this project (that's the actual reason
// chat moved to Anthropic entirely back then) — this narrower,
// windowed-content delivery role mitigates but doesn't eliminate that
// risk, and it's worth real testing before trusting this in front of
// students at any real volume.
const WALKTHROUGH_TURN_MODEL = 'gpt-5.6-luna';

function toUsage(usage: OpenAI.Responses.ResponseUsage | null | undefined): TokenUsage {
  return { inputTokens: usage?.input_tokens ?? 0, outputTokens: usage?.output_tokens ?? 0 };
}

// No manual cache_control needed here the way anthropic.ts needs it —
// OpenAI's automatic prompt caching applies to any repeated prefix
// without opting in, so resending the same growing history/instructions
// each turn (required regardless, this API is stateless too) is already
// eligible for the cached rate on its own.
export async function openaiChatComplete(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  file: AttachedFile | null = null
): Promise<{ output: ChatModelOutput; usage: TokenUsage }> {
  const client = createOpenAIChatClient();

  // A student's own ad hoc attachment (Step 3.13) — native input_file/
  // input_image content on this one turn only, never Mathpix'd
  // (ephemeral and ungraded, not course material) and never part of
  // `history` on a later turn.
  const userContentParts: OpenAI.Responses.ResponseInputContent[] = [];
  if (file) {
    const dataUrl = `data:${file.mimeType};base64,${file.buffer.toString('base64')}`;
    if (file.mimeType === 'application/pdf') {
      userContentParts.push({ type: 'input_file', filename: file.name, file_data: dataUrl });
    } else {
      userContentParts.push({ type: 'input_image', detail: 'auto', image_url: dataUrl });
    }
  }
  userContentParts.push({ type: 'input_text', text: userContent });

  const response = await client.responses.create({
    model: CHAT_MODEL,
    instructions: system,
    input: [
      ...history.map((turn) => ({ role: turn.role, content: turn.content })),
      { role: 'user', content: userContentParts },
    ],
    max_output_tokens: maxTokens,
    reasoning: { effort: 'xhigh' },
    text: { format: { type: 'json_schema', name: 'chat_turn', schema: buildResponseSchema(includeTitle), strict: true } },
  });
  return { output: parseChatModelOutput(response.output_text), usage: toUsage(response.usage) };
}

// One-time precompute for a cached problem walkthrough — Terra, no
// history/attachment (a single self-contained solve), run once per
// (material, problem number) ever and cached, not per student or turn.
export async function openaiGenerateWalkthrough(
  instructions: string,
  maxTokens: number
): Promise<{ output: WalkthroughGenerationOutput; usage: TokenUsage }> {
  const client = createOpenAIChatClient();
  const response = await client.responses.create({
    model: CHAT_MODEL,
    input: [{ role: 'user', content: instructions }],
    max_output_tokens: maxTokens,
    reasoning: { effort: 'xhigh' },
    text: { format: { type: 'json_schema', name: 'walkthrough', schema: buildWalkthroughSchema(), strict: true } },
  });
  return { output: parseWalkthroughGenerationOutput(response.output_text), usage: toUsage(response.usage) };
}

// Per-turn delivery for an active walkthrough — Luna by default (the
// cheap responder within the GPT family), or Terra when tier is
// 'escalation' — a turn Luna flagged as outside what it was given
// (onTrack: false) gets one real turn from the same model that solved
// the problem in the first place, still within the same schema
// (studentAttempted still gates step-advancement; onTrack is irrelevant
// at this tier and ignored by the caller). `xhigh` effort is not
// optional for the delivery tier — Step 3.6 found the bare model string
// defaults to `medium`, which benchmarks meaningfully weaker (Intelligence
// Index 38 vs 51 at `xhigh`). `system` is the behavioral prompt plus the
// walkthrough context (src/lib/chat/walkthrough.ts's buildWindowedContext
// for delivery, buildFullContext for escalation) concatenated by the caller.
export async function openaiWalkthroughTurn(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  tier: 'delivery' | 'escalation' = 'delivery'
): Promise<{ output: WalkthroughTurnOutput; usage: TokenUsage }> {
  const client = createOpenAIChatClient();
  const response = await client.responses.create({
    model: tier === 'escalation' ? CHAT_MODEL : WALKTHROUGH_TURN_MODEL,
    instructions: system,
    input: [
      ...history.map((turn) => ({ role: turn.role, content: turn.content })),
      { role: 'user', content: userContent },
    ],
    max_output_tokens: maxTokens,
    reasoning: { effort: 'xhigh' },
    text: { format: { type: 'json_schema', name: 'walkthrough_turn', schema: buildWalkthroughTurnSchema(includeTitle), strict: true } },
  });
  return { output: parseWalkthroughTurnOutput(response.output_text), usage: toUsage(response.usage) };
}

export interface Classification {
  sectionId: string | null;
  newSectionTitle: string | null;
  type: string;
  name: string;
  taughtDate: string | null;
  dueDate: string | null;
  closesDate: string | null;
  access: 'Students' | 'Bot only' | 'Hidden';
  prerequisites: string[];
}

export interface LineVerdict {
  index: number;
  needsReview: boolean;
  suggestedText: string;
}

export interface ImageDescription {
  index: number;
  description: string;
}

export interface ClassifyAndReviewResult {
  classification: Classification;
  lineVerdicts: LineVerdict[];
  imageDescriptions: ImageDescription[];
}

interface RawResponse extends Classification {
  lineVerdicts?: { index: number; needsReview: boolean; suggestedText?: string }[];
  imageDescriptions?: ImageDescription[];
}

function parseModelJson<T>(raw: string): T {
  const trimmed = raw.trim();
  const jsonText = trimmed.startsWith('```')
    ? trimmed.replace(/^```(json)?/, '').replace(/```$/, '').trim()
    : trimmed;
  try {
    return JSON.parse(jsonText) as T;
  } catch {
    throw new Error('Extraction model did not return valid JSON.');
  }
}

// One call: classifies the material (section/type/name/dates/access/
// prerequisites) AND, in the same request, gives a second opinion on
// whatever Mathpix's own confidence gate flagged (src/lib/ingest/mathpix.ts)
// plus descriptions for any images a DOCX's structural check found.
// Merged specifically so the review portion gets the full document as
// context for free — classification already has to send it as input,
// so there's no separate "send the whole document again" cost the way
// two standalone calls would have.
//
// A total call failure (network/API error, unparseable JSON) propagates
// and fails the upload — classification has always been load-bearing
// for creating the material row, there's no sensible default to fall
// back to. A successful-but-incomplete response (e.g. a verdict missing
// suggestedText) is backfilled defensively rather than treated as fatal.
export async function classifyAndReview(
  text: string,
  filename: string,
  existingSections: { id: string; title: string; itemNames: string[] }[],
  flaggedLines: { index: number; text: string }[],
  images: { index: number; buffer: Buffer; mimeType: string }[]
): Promise<ClassifyAndReviewResult> {
  const client = createOpenAIClient();
  const instructions = buildClassifyAndReviewPrompt(existingSections, flaggedLines.length > 0, images.length > 0);

  const content: OpenAI.Responses.ResponseInputContent[] = [
    {
      type: 'input_text',
      text: `${instructions}\n\nThe original filename is "${filename}".\n\nDocument text:\n\n${text}`,
    },
  ];
  if (flaggedLines.length > 0) {
    content.push({
      type: 'input_text',
      text: `Flagged lines (from a separate OCR confidence check on the original file — use the document text above for context when reviewing these):\n${flaggedLines
        .map((l) => `[${l.index}] ${l.text}`)
        .join('\n')}`,
    });
  }
  for (const img of images) {
    content.push({ type: 'input_text', text: `Image [${img.index}]:` });
    content.push({
      type: 'input_image',
      detail: 'auto',
      image_url: `data:${img.mimeType};base64,${img.buffer.toString('base64')}`,
    });
  }

  const response = await client.responses.create({
    model: EXTRACT_MODEL,
    input: [{ role: 'user', content }],
  });

  const raw = parseModelJson<RawResponse>(response.output_text);

  const classification: Classification = {
    sectionId: raw.sectionId,
    newSectionTitle: raw.newSectionTitle,
    type: raw.type,
    name: raw.name,
    taughtDate: raw.taughtDate,
    dueDate: raw.dueDate,
    closesDate: raw.closesDate,
    access: raw.access,
    prerequisites: raw.prerequisites,
  };

  const textByIndex = new Map(flaggedLines.map((l) => [l.index, l.text]));
  const lineVerdicts: LineVerdict[] = (
    raw.lineVerdicts ?? flaggedLines.map((l) => ({ index: l.index, needsReview: true, suggestedText: l.text }))
  ).map((v) => ({ ...v, suggestedText: v.suggestedText || textByIndex.get(v.index) || '' }));

  return { classification, lineVerdicts, imageDescriptions: raw.imageDescriptions ?? [] };
}

export async function embed(texts: string[]): Promise<number[][]> {
  const client = createOpenAIClient();
  const response = await client.embeddings.create({ model: EMBED_MODEL, input: texts });
  return response.data.map((d) => d.embedding);
}
