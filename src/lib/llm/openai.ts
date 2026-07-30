import OpenAI from 'openai';
import { buildClassifyAndReviewPrompt } from './prompts/classify-and-review';
import { logLlmUsage } from './usage';

// Ingestion-only OpenAI client (cost refactor Phase 2 dropped GPT as a
// chat provider entirely — see src/lib/llm/anthropic.ts, now the only
// path a student's message ever reaches a model through). This file
// only ever handles teacher-upload-time classification/review and
// embeddings — Anthropic has no embeddings product, so this stays a
// genuinely different provider for that reason alone, not a
// student-facing alternative anymore.
export function createOpenAIClient() {
  return new OpenAI({ apiKey: process.env.OPENAI_INGESTION_API_KEY! });
}

// Runs once per upload, not per chat message — mini tier is plenty and
// meaningfully cheaper than full-size models for a one-time job.
const EXTRACT_MODEL = 'gpt-5.4-mini';
const EMBED_MODEL = 'text-embedding-3-small';
// classifyAndReview is the one OpenAI call in this file that had no
// output cap at all — input already scales with document length
// (uncapped, pre-chunking), so at minimum the output side shouldn't be
// unbounded too. Generous: per-line verdicts + image descriptions for a
// large document is real volume, this just backstops a runaway response.
const CLASSIFY_REVIEW_MAX_OUTPUT_TOKENS = 16384;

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
    max_output_tokens: CLASSIFY_REVIEW_MAX_OUTPUT_TOKENS,
  });
  // Bypasses the chat.ts chokepoint (no session, no scrubbing needed —
  // this is teacher-uploaded material, not student chat), so it logs
  // usage directly rather than through chat.ts's orchestration functions.
  void logLlmUsage('classifyAndReview', 'openai', EXTRACT_MODEL, null, {
    inputTokens: response.usage?.input_tokens ?? 0,
    outputTokens: response.usage?.output_tokens ?? 0,
    cacheReadTokens: response.usage?.input_tokens_details?.cached_tokens ?? 0,
    cacheCreationTokens: 0,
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
  // No output/cache concept for an embeddings call — prompt_tokens is the
  // only real signal the API returns.
  void logLlmUsage('embed', 'openai', EMBED_MODEL, null, {
    inputTokens: response.usage?.prompt_tokens ?? 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
  });
  return response.data.map((d) => d.embedding);
}
