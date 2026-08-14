import OpenAI from 'openai';
import { buildClassifyAndReviewPrompt } from './prompts/classify-and-review';
import { buildResolveMaterialPrompt, type MaterialCandidate } from './prompts/resolve-material';
import { logLlmUsage } from './usage';
import {
  buildTutorTurnSchema,
  parseTutorTurnOutput,
  buildOpenProblemTool,
  buildAdvanceStepTool,
  buildExitWalkthroughTool,
  buildAnswerAsideTool,
  buildEscalateTool,
  buildWalkthroughSchema,
  parseWalkthroughGenerationOutput,
  buildNotesOnlySelectionSchema,
  parseNotesOnlySelectionOutput,
  repairStrayEscapes,
  hasDangerousControlChars,
  stripDangerousControlChars,
  type TutorTurnOutput,
  type WalkthroughGenerationOutput,
  type NotesOnlySelectionOutput,
} from '@/lib/rag/prompt';
import { buildSafetyCheckSchema, parseSafetyCheckOutput, type SafetyCheckOutput } from '@/lib/llm/prompts/safety-check';
import { buildStudentMemorySchema, parseStudentMemoryOutput, type StudentMemoryOutput } from '@/lib/chat/memorySchema';
import type { ChatTurn, AttachedFile, TokenUsage, ToolHandlers, ToolCallRecord, ToolExecutionResult } from './chat';

// The only provider for student chat now (full migration off Anthropic —
// pricing-driven: OpenAI cut Luna 80% and Terra 20% on 2026-07-30,
// putting both meaningfully below Sonnet 5's post-2026-08-31 rate). Two
// separate keys/clients, same as before this migration: ingestion
// (classification/review, embeddings) stays on its own key from the
// student-facing chat path, for usage attribution and blast-radius
// reasons, not a functional requirement.
export function createOpenAIClient() {
  return new OpenAI({ apiKey: process.env.OPENAI_INGESTION_API_KEY! });
}

function createOpenAIChatClient() {
  return new OpenAI({ apiKey: process.env.OPENAI_CHAT_API_KEY! });
}

// Runs once per upload, not per chat message — mini tier is plenty and
// meaningfully cheaper than full-size models for a one-time job.
const EXTRACT_MODEL = 'gpt-5.4-mini';
const EMBED_MODEL = 'text-embedding-3-small';

// Strong tier — walkthrough generation and escalation only, mirroring
// the pre-migration Sonnet role. Not used for ordinary chat or per-turn
// walkthrough delivery (see ORDINARY_CHAT_MODEL/WALKTHROUGH_TURN_MODEL
// below) — Luna's 2026-07-30 price cut (80%, vs Terra's 20%) made it
// cheap enough to carry the routine per-turn load, reserving Terra for
// the one-time generation call and the "delivery model is stuck" escape
// valve, where quality matters most and volume is lowest.
export const MODEL = 'gpt-5.6-terra';
// Delivery tier for an active problem walkthrough — the cheap per-turn
// responder. Never solves fresh math itself; Terra already solved the
// problem once at generation time, so this model's ceiling barely
// matters here — it's presenting pre-computed content and comparing
// against a pre-computed checkpoint, not reasoning from scratch.
export const WALKTHROUGH_TURN_MODEL = 'gpt-5.6-luna';
// Ordinary chat's own delivery tier — a separate named constant from
// WALKTHROUGH_TURN_MODEL even though it's the same model today, same
// reasoning as the pre-migration Anthropic side: the two roles could
// diverge later, and unlike walkthrough delivery this model is doing
// real, live reasoning every turn, not presenting pre-computed content.
export const ORDINARY_CHAT_MODEL = 'gpt-5.6-luna';
// Every gpt-5.6 model defaults to `medium` reasoning effort unless told
// otherwise, and the published Luna/Terra benchmark numbers this
// migration's pricing case rests on were measured at `xhigh`, not the
// default — omitting this would quietly run every student-facing call
// below the capability its benchmark implies. Applied uniformly across
// chat, delivery, generation, and escalation; classifyAndReview/embed
// are unaffected (gpt-5.4-mini and the embedding model don't take this
// parameter).
const REASONING_EFFORT = { effort: 'xhigh' as const };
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
  // Ingestion enumeration (batch-generation prerequisite) — topics is
  // simple model judgment; problemNumbers is meant to be a plain
  // presence check the model can read straight off the page, then
  // unioned server-side (pipeline.ts) with a deterministic regex scan
  // of the same numbered-heading pattern verifyProblemNumber's own
  // extraction already relies on — neither list is trusted alone.
  topics: string[];
  problemNumbers: number[];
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
    // Same repair as the chat-side parsers (rag/prompt.ts) — ingestion
    // review text routinely carries LaTeX/Mathpix OCR output through
    // this same strict-json_schema path, same risk of a stray \b/\f.
    return JSON.parse(repairStrayEscapes(jsonText)) as T;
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
  existingTopics: string[],
  flaggedLines: { index: number; text: string }[],
  images: { index: number; buffer: Buffer; mimeType: string }[]
): Promise<ClassifyAndReviewResult> {
  const client = createOpenAIClient();
  const instructions = buildClassifyAndReviewPrompt(existingSections, existingTopics, flaggedLines.length > 0, images.length > 0);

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
    topics: raw.topics ?? [],
    problemNumbers: Array.isArray(raw.problemNumbers) ? raw.problemNumbers.filter((n) => Number.isFinite(n)) : [],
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

// ===== Student chat (full migration off Anthropic) =====
//
// Mirrors the tool-calling + structured-output architecture the
// pre-migration anthropic.ts had (that file is deleted now — see chat.ts,
// which owns the ToolHandlers/ToolCallRecord/ToolExecutionResult
// contract these functions implement against). Scrubbing/unscrubbing
// happens one level up in chat.ts, same as before — that's the real
// chokepoint (CLAUDE.md invariant 3), this file just takes already-
// scrubbed text and makes the API call.
//
// No manual cache_control needed the way Anthropic needed it — OpenAI's
// automatic prompt caching applies to any repeated prefix without
// opting in (confirmed readable via usage.input_tokens_details below,
// not just an assumption anymore).

function toUsage(usage: OpenAI.Responses.ResponseUsage | null | undefined): TokenUsage {
  // cache_write_tokens is real (confirmed against a live response during
  // this migration) but not yet in the installed SDK's type declarations
  // — cast defensively rather than wait on an SDK bump.
  const inputDetails = usage?.input_tokens_details as { cached_tokens?: number; cache_write_tokens?: number } | undefined;
  return {
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    cacheReadTokens: inputDetails?.cached_tokens ?? 0,
    cacheCreationTokens: inputDetails?.cache_write_tokens ?? 0,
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

// Tools + text.format json_schema are compatible in one Responses API
// request — confirmed against the live API during this migration (the
// public docs were ambiguous/contradictory on this point). The model
// calls tools normally (function_call output items); once it stops
// calling tools, output_text is constrained to the schema. Same shape
// as the pre-migration Anthropic side, just a different wire format.
function toFunctionTool(tool: Record<string, unknown>): OpenAI.Responses.FunctionTool {
  return {
    type: 'function',
    name: tool.name as string,
    description: tool.description as string,
    parameters: tool.input_schema as Record<string, unknown>,
    strict: true,
  };
}

// Split by call site (chat mode redesign, Step 2) — exit_walkthrough and
// answer_aside only make sense once a walkthrough is actually active, so
// they're delivery-only. open_problem/advance_step stay shared: a
// free-form problem reference should still be able to open a walkthrough
// from ordinary chat, and advance_step's handler is already defensive
// (route.ts returns "no problem is currently open" rather than erroring)
// if the model ever called it with nothing active.
const CHAT_TOOLS: OpenAI.Responses.Tool[] = [toFunctionTool(buildOpenProblemTool()), toFunctionTool(buildAdvanceStepTool())];
const DELIVERY_TOOLS: OpenAI.Responses.Tool[] = [
  ...CHAT_TOOLS,
  toFunctionTool(buildExitWalkthroughTool()),
  toFunctionTool(buildAnswerAsideTool()),
  toFunctionTool(buildEscalateTool()),
];

// Bounds a single turn's tool round-trips — not a normal-case limit (a
// student demonstrating several steps at once might trigger 2-4
// advance_step calls plus one open_problem), just a backstop against a
// runaway loop. Same value as the pre-migration Anthropic side.
const MAX_TOOL_ITERATIONS = 8;

export interface ToolLoopResult {
  output: TutorTurnOutput;
  usage: TokenUsage;
  toolCalls: ToolCallRecord[];
  // True if hasDangerousControlChars ever flagged this turn's output
  // (before or after the one retry below) — a production signal for the
  // repairStrayEscapes/hasDangerousControlChars corruption class
  // (rag/prompt.ts), not a correctness gate itself; the reply returned
  // here is always already clean by the time this is true (retried, then
  // defensively stripped if the retry still came back corrupted).
  corruptionDetected: boolean;
}

// Scans the two fields actually shown to a student for the corruption
// class rag/prompt.ts's hasDangerousControlChars targets. `material` is
// deliberately excluded — it's a short, model-claimed label matched
// against real retrieval server-side (chat.ts's resolveMaterialReference),
// not free-form prose, so it isn't where the real risk (backslash-heavy
// LaTeX) lives.
function outputHasCorruption(output: TutorTurnOutput): boolean {
  return hasDangerousControlChars(output.reply) || (output.title !== undefined && hasDangerousControlChars(output.title));
}

function stripOutputCorruption(output: TutorTurnOutput): TutorTurnOutput {
  return {
    ...output,
    reply: stripDangerousControlChars(output.reply),
    title: output.title !== undefined ? stripDangerousControlChars(output.title) : undefined,
  };
}

// Shared by openaiChatComplete and openaiWalkthroughDelivery — the only
// difference between "ordinary chat" and "walkthrough delivery" is which
// model answers and what system prompt/context it's given; the tool-
// calling mechanics (open_problem/advance_step, both always available so
// a free-form problem reference can open a walkthrough mid-turn even from
// the no-walkthrough-active entry point) are identical, so this loop
// lives in exactly one place.
async function runToolLoop(
  client: OpenAI,
  model: string,
  system: string,
  initialInput: OpenAI.Responses.ResponseInput,
  maxTokens: number,
  includeTitle: boolean,
  toolHandlers: ToolHandlers,
  tools: OpenAI.Responses.Tool[]
): Promise<ToolLoopResult> {
  let input: OpenAI.Responses.ResponseInput = [...initialInput];
  let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };
  const toolCalls: ToolCallRecord[] = [];

  for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
    const response = await client.responses.create({
      model,
      instructions: system,
      input,
      max_output_tokens: maxTokens,
      reasoning: REASONING_EFFORT,
      tools,
      text: { format: { type: 'json_schema', name: 'tutor_turn', schema: buildTutorTurnSchema(includeTitle), strict: true } },
    });
    usage = sumUsage(usage, toUsage(response.usage));

    const functionCalls = response.output.filter(
      (item): item is OpenAI.Responses.ResponseFunctionToolCall => item.type === 'function_call'
    );

    if (functionCalls.length === 0) {
      const parsed = parseTutorTurnOutput(response.output_text);
      if (!outputHasCorruption(parsed)) {
        return { output: parsed, usage, toolCalls, corruptionDetected: false };
      }

      // repairStrayEscapes (rag/prompt.ts) already ran inside
      // parseTutorTurnOutput and didn't fully clean this up — a stray
      // control byte survived into the parsed output (e.g. a lone \b/\f
      // with nothing after it, or a different malformed escape like the
      // captured ESC-byte incident). This is the only safe place to
      // retry: the tool-calling loop above has already finished for this
      // turn, so there's no open_problem/advance_step handler that could
      // be double-invoked by re-issuing the call. Re-issue the identical
      // request once for a fresh sample before falling back to a
      // defensive strip.
      const retryResponse = await client.responses.create({
        model,
        instructions: system,
        input,
        max_output_tokens: maxTokens,
        reasoning: REASONING_EFFORT,
        tools,
        text: { format: { type: 'json_schema', name: 'tutor_turn', schema: buildTutorTurnSchema(includeTitle), strict: true } },
      });
      usage = sumUsage(usage, toUsage(retryResponse.usage));

      // If the retry sample happened to call a tool instead of finishing
      // (a real possibility — it's a fresh, independent sample, not a
      // replay), its output_text is unreliable/empty; don't execute those
      // tool calls (that's exactly the side-effecting risk this comment
      // block above rules out) and fall back to the original parse
      // instead of trusting an empty retry.
      const retryHasToolCalls = retryResponse.output.some((item) => item.type === 'function_call');
      const retryParsed = retryHasToolCalls ? parsed : parseTutorTurnOutput(retryResponse.output_text);
      const stillCorrupted = outputHasCorruption(retryParsed);

      return {
        output: stillCorrupted ? stripOutputCorruption(retryParsed) : retryParsed,
        usage,
        toolCalls,
        corruptionDetected: true,
      };
    }

    // Preserve the response's output items (including function_call
    // items) in input for the next turn — required for the API to make
    // sense of the function_call_output items that follow, same idea as
    // re-appending assistant tool_use blocks on the Anthropic side. Cast
    // needed: ResponseOutputItem and ResponseInputItem are structurally
    // almost identical (this is the documented round-trip pattern) but
    // diverge on an unrelated variant (computer-tool-call status) that
    // this tool set never produces — the two open_problem/advance_step
    // function_call items we actually emit satisfy both types.
    input = [...input, ...(response.output as unknown as OpenAI.Responses.ResponseInput)];

    for (const call of functionCalls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.arguments) as Record<string, unknown>;
      } catch {
        // Malformed arguments — fall through with empty args; the
        // handlers below already validate their expected fields and
        // fail safely (NaN/null) rather than throw on a bad value.
      }

      let result: ToolExecutionResult;
      if (call.name === 'open_problem') {
        const problemNumbers = Array.isArray(args.problem_numbers)
          ? args.problem_numbers.filter((n): n is number => typeof n === 'number')
          : [];
        result = await toolHandlers.openProblem(problemNumbers);
        toolCalls.push({ name: 'open_problem', args: { problem_numbers: problemNumbers }, summary: result.summary });
      } else if (call.name === 'advance_step') {
        const claimedResult = typeof args.claimed_result === 'string' ? args.claimed_result : null;
        result = await toolHandlers.advanceStep(claimedResult);
        toolCalls.push({ name: 'advance_step', args: { claimed_result: claimedResult }, summary: result.summary });
      } else if (call.name === 'exit_walkthrough') {
        result = await toolHandlers.exitWalkthrough();
        toolCalls.push({ name: 'exit_walkthrough', args: {}, summary: result.summary });
      } else if (call.name === 'answer_aside') {
        result = await toolHandlers.answerAside();
        toolCalls.push({ name: 'answer_aside', args: {}, summary: result.summary });
      } else if (call.name === 'escalate') {
        result = await toolHandlers.escalate();
        toolCalls.push({ name: 'escalate', args: {}, summary: result.summary });
      } else {
        result = { content: 'Unknown tool.', summary: 'unknown tool called' };
      }

      input.push({ type: 'function_call_output', call_id: call.call_id, output: result.content });
    }
  }

  // Exceeded MAX_TOOL_ITERATIONS — a genuine edge case, not a normal
  // outcome. Fail safe with a plain reply rather than throwing the turn
  // away entirely. Same fallback shape as the pre-migration Anthropic side.
  // distressSignal: 'none' here is deliberate, not an oversight — this
  // path never actually reached a real model judgment on this turn's
  // content (the loop just ran out of iterations), unlike a genuine parse
  // failure (parseTutorTurnOutput's own catch fails closed to
  // 'ambiguous' instead, see rag/prompt.ts) which at least had real model
  // output to fail on.
  return {
    output: {
      reply: "Sorry, I'm having trouble with this one — could you try rephrasing?",
      onTopic: true,
      problemComplete: false,
      material: null,
      distressSignal: 'none',
    },
    usage,
    toolCalls,
    corruptionDetected: false,
  };
}

export async function openaiChatComplete(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  toolHandlers: ToolHandlers,
  files: AttachedFile[] = []
): Promise<ToolLoopResult> {
  const client = createOpenAIChatClient();
  const input: OpenAI.Responses.ResponseInput = history.map((turn) => ({ role: turn.role, content: turn.content }));

  // A student's own ad hoc attachment(s) (Step 3.13) — native
  // input_file/input_image content on this one turn only, never
  // Mathpix'd (ephemeral and ungraded, not course material) and never
  // part of `history` on a later turn. Can be several now (one upload
  // plus any number of handwritten notes), all riding in the same
  // user turn.
  if (files.length > 0) {
    const parts: OpenAI.Responses.ResponseInputContent[] = files.map((file) => {
      const dataUrl = `data:${file.mimeType};base64,${file.buffer.toString('base64')}`;
      return file.mimeType === 'application/pdf'
        ? { type: 'input_file', filename: file.name, file_data: dataUrl }
        : { type: 'input_image', detail: 'auto', image_url: dataUrl };
    });
    parts.push({ type: 'input_text', text: userContent });
    input.push({ role: 'user', content: parts });
  } else {
    input.push({ role: 'user', content: userContent });
  }

  return runToolLoop(client, ORDINARY_CHAT_MODEL, system, input, maxTokens, includeTitle, toolHandlers, CHAT_TOOLS);
}

// One-time precompute for a cached problem walkthrough — Terra, no
// history/attachment/tools (a single self-contained solve), run once per
// (material, problem number) ever and cached, not per student or turn.
export async function openaiGenerateWalkthrough(
  instructions: string,
  maxTokens: number
): Promise<{ output: WalkthroughGenerationOutput; usage: TokenUsage }> {
  const client = createOpenAIChatClient();
  const response = await client.responses.create({
    model: MODEL,
    input: [{ role: 'user', content: instructions }],
    max_output_tokens: maxTokens,
    reasoning: REASONING_EFFORT,
    text: { format: { type: 'json_schema', name: 'walkthrough', schema: buildWalkthroughSchema(), strict: true } },
  });
  return { output: parseWalkthroughGenerationOutput(response.output_text), usage: toUsage(response.usage) };
}

// Per-turn delivery for an active walkthrough — Luna 4.5 ONLY, the cheap
// responder. A turn this model can't handle from its windowed context
// alone calls the escalate tool (DELIVERY_TOOLS below) mid-turn instead
// of flagging a separate call — same model, same turn, no redelivery
// round-trip. See buildEscalateTool's comment (rag/prompt.ts) for why
// this replaced the old two-call Terra-escalation path.
export async function openaiWalkthroughDelivery(
  system: string,
  userContent: string,
  history: ChatTurn[],
  maxTokens: number,
  includeTitle: boolean,
  toolHandlers: ToolHandlers
): Promise<ToolLoopResult> {
  const client = createOpenAIChatClient();
  const input: OpenAI.Responses.ResponseInput = history.map((turn) => ({ role: turn.role, content: turn.content }));
  input.push({ role: 'user', content: userContent });

  return runToolLoop(client, WALKTHROUGH_TURN_MODEL, system, input, maxTokens, includeTitle, toolHandlers, DELIVERY_TOOLS);
}

// Final-backup material disambiguation (walkthrough.ts's
// verifyProblemNumber) — only reached when a deterministic
// problem_numbers-containment query finds more than one real candidate,
// which no earlier tier has a principled way to break a tie on. Luna,
// not Terra: this is a short classification pick over a few hundred
// tokens of metadata, not a reasoning-heavy task. "none" is a real,
// expected output, not an error — the prompt explicitly asks the model
// to say so rather than guess when the message gives no real signal.
export async function resolveMaterialAmbiguity(
  candidates: MaterialCandidate[],
  problemNumber: number,
  message: string
): Promise<{ materialId: string | null; usage: TokenUsage }> {
  const client = createOpenAIChatClient();
  const system = buildResolveMaterialPrompt(candidates, problemNumber);
  const idEnum = [...candidates.map((c) => c.id), 'none'];

  const response = await client.responses.create({
    model: WALKTHROUGH_TURN_MODEL,
    instructions: system,
    input: [{ role: 'user', content: message }],
    max_output_tokens: 200,
    reasoning: REASONING_EFFORT,
    text: {
      format: {
        type: 'json_schema',
        name: 'resolve_material',
        schema: {
          type: 'object',
          properties: {
            materialId: {
              type: 'string',
              enum: idEnum,
              description: 'The id of the candidate the student actually means, or "none" if their message gives no real signal to distinguish the candidates — never guess.',
            },
          },
          required: ['materialId'],
          additionalProperties: false,
        },
        strict: true,
      },
    },
  });

  let materialId: string | null = null;
  try {
    // Same repair as every other strict-json_schema parse in this file —
    // lower risk here (a short enum pick, no free-form math) but cheap
    // to cover with the same pattern.
    const parsed = JSON.parse(repairStrayEscapes(response.output_text)) as { materialId: string };
    materialId = parsed.materialId === 'none' ? null : parsed.materialId;
  } catch {
    // Fail closed to "couldn't resolve," same posture as every other
    // ambiguous-match path here — never fabricate a pick on a parse miss.
  }
  return { materialId, usage: toUsage(response.usage) };
}

// Notes-only mode's selection-only pass (src/lib/rag/prompt.ts's
// buildNotesOnlySelectionPrompt) — same shape as resolveMaterialAmbiguity
// above: a standalone Luna call, no history, no tools, strict json_schema
// output. Deliberately WALKTHROUGH_TURN_MODEL (Luna), not MODEL (Terra) —
// this is a mechanical "find and copy the relevant substring(s)" task,
// not a reasoning-heavy one, same tier as every other lightweight
// structured pick in this file.
export async function selectNotesOnlyExcerpts(
  instructions: string,
  maxTokens: number
): Promise<{ output: NotesOnlySelectionOutput; usage: TokenUsage }> {
  const client = createOpenAIChatClient();
  const response = await client.responses.create({
    model: WALKTHROUGH_TURN_MODEL,
    input: [{ role: 'user', content: instructions }],
    max_output_tokens: maxTokens,
    reasoning: REASONING_EFFORT,
    text: {
      format: { type: 'json_schema', name: 'notes_only_selection', schema: buildNotesOnlySelectionSchema(), strict: true },
    },
  });
  return { output: parseNotesOnlySelectionOutput(response.output_text), usage: toUsage(response.usage) };
}

// Standalone safety-check call (src/lib/llm/prompts/safety-check.ts) —
// fired synchronously mid-turn (route.ts) only when the main tutoring
// call's own distressSignal came back 'ambiguous'. Deliberately MODEL
// (Terra, the strong tier), not WALKTHROUGH_TURN_MODEL/ORDINARY_CHAT_MODEL
// (Luna) — this is the last check before a real human either does or
// doesn't get an alert about a student, so it gets the most careful model
// tier this app has, at the same REASONING_EFFORT (xhigh) every other
// Terra call uses. No history/tools — a single self-contained
// classification, same shape as resolveMaterialAmbiguity above.
export async function openaiSafetyCheck(instructions: string): Promise<{ output: SafetyCheckOutput; usage: TokenUsage }> {
  const client = createOpenAIChatClient();
  const response = await client.responses.create({
    model: MODEL,
    input: [{ role: 'user', content: instructions }],
    max_output_tokens: 1024,
    reasoning: REASONING_EFFORT,
    text: { format: { type: 'json_schema', name: 'safety_check', schema: buildSafetyCheckSchema(), strict: true } },
  });
  return { output: parseSafetyCheckOutput(response.output_text), usage: toUsage(response.usage) };
}

// ===== Batch walkthrough generation =====
//
// Same model/schema/effort as the live one-shot openaiGenerateWalkthrough
// above — the only difference is how the request reaches the API: one
// JSONL file of many requests via the Batch API instead of N separate
// synchronous calls. Verified against the real API before this was
// written (uploaded a real file, submitted a real batch, got a real
// batch_... id back) rather than assumed from documentation alone.

export interface BatchWalkthroughRequest {
  customId: string; // `${materialId}:${problemNumber}` — walkthrough.ts's convention, not parsed here
  instructions: string;
}

// Uploads the JSONL and submits the batch; returns the OpenAI batch id.
// Caller (walkthrough.ts) is responsible for recording it in
// material_batch_jobs — this function only talks to OpenAI.
export async function submitWalkthroughBatch(requests: BatchWalkthroughRequest[], maxTokens: number): Promise<string> {
  const client = createOpenAIChatClient();

  const lines = requests.map((r) =>
    JSON.stringify({
      custom_id: r.customId,
      method: 'POST',
      url: '/v1/responses',
      body: {
        model: MODEL,
        input: [{ role: 'user', content: r.instructions }],
        max_output_tokens: maxTokens,
        reasoning: REASONING_EFFORT,
        text: { format: { type: 'json_schema', name: 'walkthrough', schema: buildWalkthroughSchema(), strict: true } },
      },
    })
  );

  const file = await client.files.create({
    file: new File([lines.join('\n') + '\n'], 'walkthrough-batch.jsonl', { type: 'application/jsonl' }),
    purpose: 'batch',
  });
  const batch = await client.batches.create({
    input_file_id: file.id,
    endpoint: '/v1/responses',
    completion_window: '24h',
  });
  return batch.id;
}

export interface BatchStatus {
  status: OpenAI.Batches.Batch['status'];
  outputFileId: string | null;
}

export async function getWalkthroughBatchStatus(batchId: string): Promise<BatchStatus> {
  const client = createOpenAIChatClient();
  const batch = await client.batches.retrieve(batchId);
  return { status: batch.status, outputFileId: batch.output_file_id ?? null };
}

export interface BatchWalkthroughResult {
  customId: string;
  output: WalkthroughGenerationOutput | null;
  error: string | null;
  usage: TokenUsage;
}

// Downloads and parses a completed batch's output file — one JSON
// object per line, each carrying back the custom_id it was submitted
// with (OpenAI's own pairing mechanism, not something walkthrough.ts
// has to track itself) plus either a response body or an error.
//
// Confirmed against a real completed batch, not assumed: the raw body
// here has no `output_text` convenience field — that's a getter the SDK
// computes client-side on a live `responses.create()` return value, not
// something present in the stored JSON. The raw shape is `body.output`,
// an array of items (a `reasoning` item, then a `message` item) — the
// actual text is at the message item's `content[0].text`. First attempt
// assumed `output_text` existed here and silently produced zero stored
// walkthroughs from a fully successful batch — fixed after inspecting
// the actual file, not by guessing again.
function extractOutputText(body: unknown): string | null {
  const output = (body as { output?: unknown[] } | undefined)?.output;
  if (!Array.isArray(output)) return null;
  for (const item of output) {
    const typed = item as { type?: string; content?: { type?: string; text?: string }[] };
    if (typed.type !== 'message' || !Array.isArray(typed.content)) continue;
    const textBlock = typed.content.find((c) => c.type === 'output_text');
    if (textBlock?.text) return textBlock.text;
  }
  return null;
}

export async function retrieveWalkthroughBatchResults(outputFileId: string): Promise<BatchWalkthroughResult[]> {
  const client = createOpenAIChatClient();
  const response = await client.files.content(outputFileId);
  const text = await response.text();

  const results: BatchWalkthroughResult[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const parsed = JSON.parse(line) as {
      custom_id: string;
      response?: { body?: { usage?: OpenAI.Responses.ResponseUsage } };
      error?: { message?: string } | null;
    };
    // Usage reflects real billing regardless of whether we go on to
    // successfully store the result — a request that generated tokens
    // but then failed to parse/extract is still money spent, and the
    // point of this fix is to stop that from going untracked (found by
    // reconstructing a whole run's cost from the raw file by hand,
    // which should never have been necessary).
    const usage = toUsage(parsed.response?.body?.usage);
    if (parsed.error) {
      results.push({ customId: parsed.custom_id, output: null, error: parsed.error.message ?? 'Batch request failed.', usage });
      continue;
    }
    const outputText = extractOutputText(parsed.response?.body);
    results.push({
      customId: parsed.custom_id,
      output: outputText ? parseWalkthroughGenerationOutput(outputText) : null,
      error: outputText ? null : 'No output_text found in batch response body.',
      usage,
    });
  }
  return results;
}

// ===== Batch student-memory consolidation =====
//
// Nightly per-student consolidation (src/lib/chat/memory.ts) — same
// upload-JSONL/submit-batch/poll/download shape as the walkthrough batch
// above, just a different schema and a different (cheap) model tier.
// Luna (ORDINARY_CHAT_MODEL), not Terra/MODEL — this is everyday
// judgment over a day's transcript per student, not a hard-reasoning
// one-time solve; real pricing math ruled Terra out for this job at
// class-wide nightly volume (see AUDIT.md-era planning notes). Reuses
// getWalkthroughBatchStatus directly (client.batches.retrieve is fully
// generic already — no reason to duplicate it under a new name) and
// mirrors extractOutputText's JSONL-line-parsing shape rather than
// inventing a different one.

export interface BatchMemoryConsolidationRequest {
  customId: string; // `${classId}:${ownerCode}` — memory.ts's convention, not parsed here
  instructions: string;
}

export async function submitMemoryConsolidationBatch(
  requests: BatchMemoryConsolidationRequest[],
  maxTokens: number
): Promise<string> {
  const client = createOpenAIChatClient();

  const lines = requests.map((r) =>
    JSON.stringify({
      custom_id: r.customId,
      method: 'POST',
      url: '/v1/responses',
      body: {
        model: ORDINARY_CHAT_MODEL,
        input: [{ role: 'user', content: r.instructions }],
        max_output_tokens: maxTokens,
        reasoning: REASONING_EFFORT,
        text: { format: { type: 'json_schema', name: 'student_memory', schema: buildStudentMemorySchema(), strict: true } },
      },
    })
  );

  const file = await client.files.create({
    file: new File([lines.join('\n') + '\n'], 'memory-consolidation-batch.jsonl', { type: 'application/jsonl' }),
    purpose: 'batch',
  });
  const batch = await client.batches.create({
    input_file_id: file.id,
    endpoint: '/v1/responses',
    completion_window: '24h',
  });
  return batch.id;
}

export interface BatchMemoryConsolidationResult {
  customId: string;
  output: StudentMemoryOutput | null;
  error: string | null;
  usage: TokenUsage;
}

export async function retrieveMemoryConsolidationBatchResults(outputFileId: string): Promise<BatchMemoryConsolidationResult[]> {
  const client = createOpenAIChatClient();
  const response = await client.files.content(outputFileId);
  const text = await response.text();

  const results: BatchMemoryConsolidationResult[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const parsed = JSON.parse(line) as {
      custom_id: string;
      response?: { body?: { usage?: OpenAI.Responses.ResponseUsage } };
      error?: { message?: string } | null;
    };
    // Same "log real billing regardless of downstream parse success" as
    // retrieveWalkthroughBatchResults above.
    const usage = toUsage(parsed.response?.body?.usage);
    if (parsed.error) {
      results.push({ customId: parsed.custom_id, output: null, error: parsed.error.message ?? 'Batch request failed.', usage });
      continue;
    }
    const outputText = extractOutputText(parsed.response?.body);
    results.push({
      customId: parsed.custom_id,
      output: outputText ? parseStudentMemoryOutput(outputText) : null,
      error: outputText ? null : 'No output_text found in batch response body.',
      usage,
    });
  }
  return results;
}
