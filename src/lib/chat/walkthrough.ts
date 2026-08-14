import { createAdminClient } from '@/lib/db/admin';
import { retrieveContext, getMaterialsByIds, extractNumberedItem, findLikelyMaterials } from '@/lib/rag/retrieve';
import { generateWalkthroughComplete } from '@/lib/llm/chat';
import {
  submitWalkthroughBatch,
  getWalkthroughBatchStatus,
  retrieveWalkthroughBatchResults,
  resolveMaterialAmbiguity,
  MODEL as OPENAI_MODEL,
  WALKTHROUGH_TURN_MODEL as OPENAI_WALKTHROUGH_MODEL,
} from '@/lib/llm/openai';
import { logLlmUsage } from '@/lib/llm/usage';
import { buildGenerateWalkthroughInstructions } from '@/lib/llm/prompts/generate-walkthrough';
import { checkGenerationLimit, recordGeneration } from '@/lib/chat/rateLimit';
import { getActiveWalkthroughId, getQueuedProblems, setQueuedProblems, type QueuedProblem, type AttributedChatTurn } from '@/lib/chat/history';
import { stripLoneSurrogates } from '@/lib/chat/sanitize';
import type { WalkthroughStep } from '@/lib/rag/prompt';
import type { NameFields } from '@/lib/scrub/names';
import type { ChatTurn } from '@/lib/llm/chat';

// Cached problem walkthroughs (Step 3.17) — Sonnet solves one specific
// numbered problem once; the result is cached here and reused by every
// student in the class who asks about the same problem, not regenerated
// per student or per turn. Orchestration + storage only — the actual
// model calls route through src/lib/llm/chat.ts (the scrub chokepoint,
// CLAUDE.md invariant 3), never called directly from here.
//
// This cached content is answer-key-equivalent: never embedded/indexed
// for retrieval, never exposed via any student-reachable endpoint — only
// ever read here, server-side, to build a delivery prompt.

const NEUTRAL_NAMES: NameFields = { firstName: null, lastName: null, nickname: null };

export interface ProblemReference {
  materialId: string;
  problemNumber: number;
  problemText: string;
}

async function getSectionMaterials(sectionId: string): Promise<{ id: string; name: string; content: string }[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('materials')
    .select('id, name, content')
    .eq('section_id', sectionId)
    .neq('access', 'Hidden');
  if (error) throw new Error(error.message);
  return (data ?? []).filter((m): m is { id: string; name: string; content: string } => !!m.content);
}

// The explicit-scope candidate set verifyProblemNumber checks first,
// before falling back to a specific fallback material or class-wide
// discovery. Deliberately just the explicit scope, no discovery here —
// discovery is a separate, later step inside verifyProblemNumber itself.
export async function getCandidateMaterials(
  mainSectionId?: string,
  attachedMaterialIds: string[] = []
): Promise<{ id: string; name: string; content: string }[]> {
  if (attachedMaterialIds.length > 0) return getMaterialsByIds(attachedMaterialIds);
  if (mainSectionId) return getSectionMaterials(mainSectionId);
  return [];
}

// The actual leak-prevention/fidelity check, unchanged in spirit from
// the old resolveProblemReference — only what feeds it changed. Whatever
// number the router (a model) claims the student is asking about is NOT
// trusted on its own; it's re-extracted from real material content here,
// the same "verify against real stored data, never a bare self-report"
// discipline as resolveMaterialReference in src/lib/llm/chat.ts. If it
// doesn't verify, this returns null and the caller falls through to
// ordinary chat rather than fabricating a walkthrough for a problem
// number that doesn't actually exist.
//
// This is only ever called once the router has already decided a
// problem number was named — that's the actual gate on the expensive
// class-wide discovery fallback below, not a regex checked here. A
// regex is brittle against how students actually type (typos, unusual
// phrasing); the router reading the raw message is not, and it's a call
// that already has to happen for this turn regardless.
//
// fallbackMaterialId: the active walkthrough's own material, if this
// call is happening because a student named a *different* problem
// number mid-conversation (route.ts). Attachments are per-message, not
// persistent (Composer.tsx clears them after send — only an explicit
// "Main section" survives across turns), so by the time a student says
// "let's do question 5" a few turns after attaching the PDF for
// question 4, mainSectionId/attachedMaterialIds are often both empty
// again — even though the material that almost certainly also has
// question 5 is right there, already known from the active walkthrough.
export async function verifyProblemNumber(
  problemNumber: number,
  classId: string,
  message: string,
  names: NameFields,
  mainSectionId?: string,
  attachedMaterialIds: string[] = [],
  fallbackMaterialId?: string
): Promise<ProblemReference | null> {
  const candidates = await getCandidateMaterials(mainSectionId, attachedMaterialIds);
  for (const material of candidates) {
    const problemText = extractNumberedItem(material.content, problemNumber);
    if (problemText) return { materialId: material.id, problemNumber, problemText };
  }

  if (fallbackMaterialId && !candidates.some((m) => m.id === fallbackMaterialId)) {
    const [fallback] = await getMaterialsByIds([fallbackMaterialId]);
    if (fallback) {
      const problemText = extractNumberedItem(fallback.content, problemNumber);
      if (problemText) return { materialId: fallback.id, problemNumber, problemText };
    }
  }

  // Real content-based class-wide discovery — query directly by the
  // problem_numbers metadata ingestion already extracted, rather than
  // guessing from filename word-overlap or embedding similarity (the
  // older findLikelyMaterials fallback below). Far more reliable
  // whenever it finds anything: two materials sharing distinctive name
  // words (a lecture and a practice set both called "quotient rule")
  // used to tie on name-match and get broken arbitrarily, sometimes
  // landing on a material with no numbered problems in it at all — this
  // checks the actual thing being asked about instead. Access-filtered
  // the same way findMaterialByName is (never surface a Hidden answer
  // key as a candidate).
  const db = createAdminClient();
  const { data: numberMatches, error: numberMatchError } = await db
    .from('materials')
    .select('id, name, type, topics, content, sections!inner(class_id)')
    .eq('sections.class_id', classId)
    .neq('access', 'Hidden')
    .contains('problem_numbers', [problemNumber]);
  if (numberMatchError) throw new Error(numberMatchError.message);

  const numberCandidates = (numberMatches ?? []).filter((m) => !candidates.some((c) => c.id === m.id));
  if (numberCandidates.length === 1) {
    const [only] = numberCandidates;
    const problemText = extractNumberedItem(only.content as string, problemNumber);
    if (problemText) return { materialId: only.id as string, problemNumber, problemText };
  } else if (numberCandidates.length > 1) {
    // Genuine ambiguity — more than one real candidate actually has this
    // number. This is the one case nothing deterministic can resolve, so
    // (and only so) a short Luna call picks between them using the
    // metadata each already carries (name/type/topics) PLUS each
    // candidate's own actual extracted text for this problem number —
    // the same extractNumberedItem call the winning candidate already
    // gets below,
    // reused here rather than re-implemented, so the model can content-
    // match a student's exact quoted expression against the real
    // problem instead of guessing from metadata alone. Still never the
    // rest of the document, just this one extracted item per candidate.
    const materialCandidates = numberCandidates.map((m) => ({
      id: m.id as string,
      name: m.name as string,
      type: m.type as string,
      topics: (m.topics as string[] | null) ?? [],
      problemText: extractNumberedItem(m.content as string, problemNumber) ?? '',
    }));
    const { materialId, usage } = await resolveMaterialAmbiguity(materialCandidates, problemNumber, message);
    void logLlmUsage('resolveMaterialAmbiguity', 'openai', OPENAI_WALKTHROUGH_MODEL, null, usage);
    const chosen = materialId ? numberCandidates.find((m) => m.id === materialId) : undefined;
    if (chosen) {
      const problemText = extractNumberedItem(chosen.content as string, problemNumber);
      if (problemText) return { materialId: chosen.id as string, problemNumber, problemText };
    }

    // The model still couldn't confidently pick ("none", or it named a
    // candidate whose content re-extraction came back empty) — this is
    // the one case where genuine ambiguity was CONFIRMED, not just
    // undiscovered, so return null right here rather than falling
    // through to the name/embedding-based legacy discovery below. That
    // fallback already excludes both of these real candidates by id, so
    // it could only ever surface some unrelated third material by loose
    // name/embedding similarity — silently answering a different
    // question the student didn't ask, worse than the deterministic
    // "couldn't find it, can you point me to the file?" replies the
    // caller already gives on a null return (route.ts's
    // buildProblemNotFoundReply on the regex path; the "tell the student
    // plainly, don't guess" tool-result note on the open_problem path).
    return null;
  }

  // Legacy fallback — a material ingested before problem_numbers existed
  // (or one classification simply missed) has nothing for the query
  // above to find; name/embedding-based discovery is strictly worse but
  // better than nothing for that case specifically.
  const discovered = await findLikelyMaterials(classId, message, names);
  for (const material of discovered) {
    if (candidates.some((c) => c.id === material.id)) continue;
    if (numberCandidates.some((c) => c.id === material.id)) continue;
    const problemText = extractNumberedItem(material.content, problemNumber);
    if (problemText) return { materialId: material.id, problemNumber, problemText };
  }

  return null;
}

export interface StoredWalkthrough {
  id: string;
  materialId: string;
  problemNumber: number;
  problemText: string;
  steps: WalkthroughStep[];
  citations: Record<string, { materialId: string; materialName: string; excerpt: string }>;
}

interface WalkthroughRow {
  id: string;
  material_id: string;
  problem_number: number;
  problem_text: string;
  steps: WalkthroughStep[];
  citations: StoredWalkthrough['citations'];
}

// Rows cached before checkpoint existed (pre-Phase-1) have no
// `checkpoint` key on their stored steps at all — Postgres jsonb just
// doesn't have it, TypeScript's type doesn't protect against that.
// Normalize on every read rather than trusting the stored shape.
const NONE_CHECKPOINT: WalkthroughStep['checkpoint'] = { kind: 'none', value: null, tolerance: null };

function withCheckpointDefaults(steps: WalkthroughStep[]): WalkthroughStep[] {
  return steps.map((step) => (step.checkpoint ? step : { ...step, checkpoint: NONE_CHECKPOINT }));
}

function rowToWalkthrough(row: WalkthroughRow): StoredWalkthrough {
  return {
    id: row.id,
    materialId: row.material_id,
    problemNumber: row.problem_number,
    problemText: row.problem_text,
    steps: withCheckpointDefaults(row.steps),
    citations: row.citations,
  };
}

// Single canonical walkthrough per (material, problem) — cost refactor
// Phase 1 dropped provider_family from the cache key entirely.
// Generation always runs on Sonnet now (see generateWalkthrough below),
// so a cached walkthrough is shared across every student regardless of
// which model they picked for delivery.
export async function getWalkthrough(materialId: string, problemNumber: number): Promise<StoredWalkthrough | null> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('problem_walkthroughs')
    .select('id, material_id, problem_number, problem_text, steps, citations')
    .eq('material_id', materialId)
    .eq('problem_number', problemNumber)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToWalkthrough(data as WalkthroughRow) : null;
}

export async function getMaterialSectionId(materialId: string): Promise<string> {
  const db = createAdminClient();
  const { data, error } = await db.from('materials').select('section_id').eq('id', materialId).single();
  if (error) throw new Error(error.message);
  return data.section_id as string;
}

// Cache-miss path — runs the one-time precompute call and stores the
// result. Grounding context is the same retrieveContext backbone/broad-
// sweep walk real chat already uses, treating the problem's own text as
// the "question" — no new retrieval logic, just new orchestration around
// it. NEUTRAL_NAMES (not a specific student's) is deliberate: this call
// is never tied to one student, so scrubbing a particular student's name
// out of teacher-authored problem text wouldn't even make sense.
//
// Always Sonnet (cost refactor Phase 1) — regardless of which model the
// requesting student has picked for delivery. A single canonical
// walkthrough per problem means generation quality can't depend on
// whichever student happened to trigger the cache miss; delivery still
// respects the student's own picked model (see walkthroughDeliveryComplete
// in route.ts), only generation is pinned.
interface LabeledChunk {
  label: string;
  materialId: string;
  materialName: string;
  content: string;
}

// Split out of generateWalkthrough (batch generation prerequisite) —
// this is the retrieval + prompt-construction half, reused verbatim by
// both the live single-shot path below and the batch submission path
// (submitBatchGeneration). Flattening every retrieved chunk into a
// short synthetic label is cheaper for the model to cite than a full
// material name/id, and it's the actual leak-prevention/fidelity
// mechanism: the model can only ever cite something it was actually
// given, checked in storeWalkthrough below, never trusted as a bare
// self-report (same discipline as resolveMaterialReference in
// src/lib/llm/chat.ts).
async function buildWalkthroughGenerationInput(
  classId: string,
  materialId: string,
  problemText: string
): Promise<{ instructions: string; labeled: LabeledChunk[] }> {
  const sectionId = await getMaterialSectionId(materialId);
  const context = await retrieveContext(classId, problemText, NEUTRAL_NAMES, sectionId, []);

  const labeled: LabeledChunk[] = [];
  let n = 0;
  for (const section of [...context.backboneSections, ...context.broadSweep]) {
    for (const chunk of section.chunks) {
      n += 1;
      labeled.push({ label: `C${n}`, materialId: chunk.materialId, materialName: chunk.materialName, content: chunk.content });
    }
  }

  const instructions = buildGenerateWalkthroughInstructions(
    problemText,
    labeled.map(({ label, materialName, content }) => ({ label, materialName, content }))
  );
  return { instructions, labeled };
}

// The other half — turns a model's steps output (from either the live
// call or a completed batch result) plus the labeled context it was
// generated against into a stored, citation-resolved walkthrough row.
async function storeWalkthrough(
  materialId: string,
  problemNumber: number,
  problemText: string,
  labeled: LabeledChunk[],
  steps: WalkthroughStep[]
): Promise<StoredWalkthrough> {
  const labelMap = new Map(labeled.map((l) => [l.label, l]));
  const citations: StoredWalkthrough['citations'] = {};
  const cleanedSteps: WalkthroughStep[] = steps.map((step) => {
    const validLabels = step.citedLabels.filter((l) => labelMap.has(l));
    for (const label of validLabels) {
      const entry = labelMap.get(label)!;
      citations[label] = { materialId: entry.materialId, materialName: entry.materialName, excerpt: entry.content };
    }
    return { ...step, citedLabels: validLabels };
  });

  const db = createAdminClient();
  const { data, error } = await db
    .from('problem_walkthroughs')
    .insert({
      material_id: materialId,
      problem_number: problemNumber,
      problem_text: problemText,
      steps: cleanedSteps,
      citations,
    })
    .select('id')
    .single();

  if (error) {
    // Two students hitting a cache miss for the same problem at close to
    // the same time both generate, but only one insert can win the
    // (material_id, problem_number) unique constraint — fall back to
    // reading what the other one stored, rather than error. Same race
    // is possible between a batch result and a live cache-miss landing
    // close together, not just two students.
    if (error.code === '23505') {
      const existing = await getWalkthrough(materialId, problemNumber);
      if (existing) return existing;
    }
    throw new Error(error.message);
  }

  return { id: data.id as string, materialId, problemNumber, problemText, steps: cleanedSteps, citations };
}

async function generateWalkthrough(
  classId: string,
  materialId: string,
  problemNumber: number,
  problemText: string
): Promise<StoredWalkthrough> {
  const { instructions, labeled } = await buildWalkthroughGenerationInput(classId, materialId, problemText);
  const { steps } = await generateWalkthroughComplete(instructions);
  return storeWalkthrough(materialId, problemNumber, problemText, labeled, steps);
}

// Matches chat.ts's MAX_WALKTHROUGH_TOKENS for the live path — kept as
// its own constant here rather than importing chat.ts's private one,
// since batch requests are built server-side, independent of any live
// student turn.
const BATCH_MAX_OUTPUT_TOKENS = 8192;

export interface BatchSubmissionResult {
  batchId: string;
  problemNumbers: number[];
}

// Batch generation — the teacher-triggered counterpart to the lazy,
// per-student cache-miss path above. Gated the same way live generation
// now is (isProblemsReviewed) — a teacher can't queue a batch for a
// material whose problem list they haven't confirmed either. Skips any
// problem number that already has a cached walkthrough (no reason to
// pay to regenerate something already there) and any number where
// extraction fails (a detected heading that didn't actually extract a
// real problem — logged as skipped, not a reason to fail the whole
// batch over one bad number).
export async function submitBatchGeneration(classId: string, materialId: string): Promise<BatchSubmissionResult | null> {
  if (!(await isProblemsReviewed(materialId))) return null;

  const db = createAdminClient();
  const { data: material, error } = await db
    .from('materials')
    .select('problem_numbers, content')
    .eq('id', materialId)
    .single();
  if (error) throw new Error(error.message);

  const allNumbers = (material.problem_numbers as number[] | null) ?? [];
  const content = material.content as string | null;
  if (allNumbers.length === 0 || !content) return { batchId: '', problemNumbers: [] };

  const requests: { customId: string; instructions: string; problemNumber: number }[] = [];
  for (const problemNumber of allNumbers) {
    const existing = await getWalkthrough(materialId, problemNumber);
    if (existing) continue;

    const problemText = extractNumberedItem(content, problemNumber);
    if (!problemText) continue;

    const { instructions } = await buildWalkthroughGenerationInput(classId, materialId, problemText);
    requests.push({ customId: `${materialId}:${problemNumber}`, instructions, problemNumber });
  }

  if (requests.length === 0) return { batchId: '', problemNumbers: [] };

  const batchId = await submitWalkthroughBatch(
    requests.map(({ customId, instructions }) => ({ customId, instructions })),
    BATCH_MAX_OUTPUT_TOKENS
  );

  const problemNumbers = requests.map((r) => r.problemNumber);
  const { error: insertError } = await db.from('material_batch_jobs').insert({
    material_id: materialId,
    openai_batch_id: batchId,
    problem_numbers: problemNumbers,
    status: 'validating',
  });
  if (insertError) throw new Error(insertError.message);

  return { batchId, problemNumbers };
}

export interface BatchProcessResult {
  status: string;
  stored: number[];
  failed: { problemNumber: number; error: string }[];
}

// Checks a submitted job's status and, if OpenAI has finished it, writes
// every successfully generated step set into problem_walkthroughs — the
// batch counterpart of generateWalkthrough's single insert. Re-derives
// labeled context per problem at result time rather than persisting it
// from submission time — retrieval is cheap and local, no LLM cost, and
// this keeps material_batch_jobs from needing a full context snapshot
// per problem. Accepted risk: if the underlying corpus changed
// materially between submission and completion, the re-derived context
// could differ from what the model actually saw — unlikely within a
// same-day batch window, not eliminated.
export async function processBatchJob(classId: string, jobId: string): Promise<BatchProcessResult> {
  const db = createAdminClient();
  const { data: job, error } = await db
    .from('material_batch_jobs')
    .select('id, material_id, openai_batch_id, status')
    .eq('id', jobId)
    .single();
  if (error) throw new Error(error.message);

  const { status, outputFileId } = await getWalkthroughBatchStatus(job.openai_batch_id as string);
  if (status !== job.status) {
    await db.from('material_batch_jobs').update({ status }).eq('id', jobId);
  }

  if (status !== 'completed' || !outputFileId) {
    return { status, stored: [], failed: [] };
  }

  const { data: material, error: materialError } = await db
    .from('materials')
    .select('content')
    .eq('id', job.material_id as string)
    .single();
  if (materialError) throw new Error(materialError.message);
  const content = material.content as string;
  const materialId = job.material_id as string;

  const results = await retrieveWalkthroughBatchResults(outputFileId);
  const stored: number[] = [];
  const failed: { problemNumber: number; error: string }[] = [];

  for (const result of results) {
    const problemNumber = Number(result.customId.split(':')[1]);

    // Logged unconditionally, before either failure branch below — usage
    // reflects what OpenAI actually billed for this request regardless
    // of whether the result went on to parse or store successfully.
    // This is the fix for the gap found after the last batch run: it
    // previously wasn't logged at all here, unlike every other call
    // site in the system (chat.ts's generateWalkthroughComplete etc.),
    // which meant reconstructing real cost required re-downloading the
    // raw batch file by hand.
    void logLlmUsage('processBatchJob', 'openai', OPENAI_MODEL, null, result.usage);

    if (result.error || !result.output) {
      failed.push({ problemNumber, error: result.error ?? 'Unknown batch error' });
      continue;
    }

    const problemText = extractNumberedItem(content, problemNumber);
    if (!problemText) {
      failed.push({ problemNumber, error: 'Could not re-extract problem text at result time.' });
      continue;
    }

    const { labeled } = await buildWalkthroughGenerationInput(classId, materialId, problemText);
    await storeWalkthrough(materialId, problemNumber, problemText, labeled, result.output.steps);
    stored.push(problemNumber);
  }

  await db
    .from('material_batch_jobs')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('id', jobId);

  return { status: 'completed', stored, failed };
}

// Batch generation's review gate — a teacher hasn't confirmed the
// detected topics/problem_numbers (0013/0014) yet, so walkthrough
// access for this material is withheld entirely, even for a problem
// that already has a cached walkthrough from before this gate existed.
// The gate is about trusting the material's problem list, not about
// whether generation happened — so it's checked ahead of the cache
// lookup in getOrCreateWalkthrough below, not just ahead of generation.
async function isProblemsReviewed(materialId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data, error } = await db.from('materials').select('problems_reviewed_at').eq('id', materialId).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data?.problems_reviewed_at);
}

export async function markProblemsReviewed(materialId: string): Promise<void> {
  const db = createAdminClient();
  const { error } = await db
    .from('materials')
    .update({ problems_reviewed_at: new Date().toISOString() })
    .eq('id', materialId);
  if (error) throw new Error(error.message);
}

// Returns null when a cache miss hits the class's daily new-generation
// cap (checkGenerationLimit), OR when the material's problem list
// hasn't been teacher-reviewed yet (isProblemsReviewed) — never when a
// cache *hit* is available and reviewed, and never as an error. A null
// here means "don't take the walkthrough path for this turn," not
// "something went wrong" — the caller (route.ts) falls through to
// ordinary chat, so the student still gets a real answer, just not
// through the cached path this once.
export async function getOrCreateWalkthrough(classId: string, ref: ProblemReference): Promise<StoredWalkthrough | null> {
  if (!(await isProblemsReviewed(ref.materialId))) return null;

  const existing = await getWalkthrough(ref.materialId, ref.problemNumber);
  if (existing) return existing;

  if (!(await checkGenerationLimit(classId))) return null;

  const created = await generateWalkthrough(classId, ref.materialId, ref.problemNumber, ref.problemText);
  await recordGeneration(classId);
  return created;
}

// One conversation can touch more than one problem over its life, so
// progress is keyed on (session, walkthrough), not a single column on
// chat_sessions. current_step is the actual windowing boundary consumed
// by buildWindowedContext below. isNew tells the caller whether this is
// genuinely the student's first turn on this problem in this session —
// route.ts uses it to ask where they'd like to start instead of
// assuming step 1, rather than inferring "new" from current_step === 0
// (which a returning student who hasn't progressed yet would also have).
export async function getOrCreateProgress(
  sessionId: string,
  walkthroughId: string
): Promise<{ currentStep: number; isNew: boolean }> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('walkthrough_progress')
    .select('current_step')
    .eq('session_id', sessionId)
    .eq('walkthrough_id', walkthroughId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return { currentStep: data.current_step as number, isNew: false };

  const { error: insertError } = await db
    .from('walkthrough_progress')
    .insert({ session_id: sessionId, walkthrough_id: walkthroughId, current_step: 0 });
  // Same concurrent-first-turn race as generateWalkthrough's insert — a
  // unique violation here just means the row already exists with the
  // correct starting value, not a real error, and also not genuinely
  // "new" from this caller's perspective — another turn beat it there.
  if (insertError && insertError.code !== '23505') throw new Error(insertError.message);
  return { currentStep: 0, isNew: !insertError };
}

// Whatever walkthrough chat_sessions.active_walkthrough_id points to,
// if any (chat mode redesign, Step 2) — route.ts's entry point for
// deciding whether a turn is continuing something already in progress.
// Replaces the old "most recently updated walkthrough_progress row"
// heuristic, which broke as soon as a session could touch more than one
// problem and then leave one: exiting problem 7 after having earlier
// touched problem 5 would silently fall back to problem 5 (still the
// second-most-recently-updated row) instead of returning to ordinary
// chat. The explicit pointer has no such ambiguity.
export async function getActiveProgressForSession(
  sessionId: string
): Promise<{ walkthrough: StoredWalkthrough; currentStep: number } | null> {
  const activeId = await getActiveWalkthroughId(sessionId);
  if (!activeId) return null;

  const db = createAdminClient();
  const { data, error } = await db
    .from('walkthrough_progress')
    .select('current_step, problem_walkthroughs!inner(id, material_id, problem_number, problem_text, steps, citations)')
    .eq('session_id', sessionId)
    .eq('walkthrough_id', activeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // Pointer set but no progress row — shouldn't happen (the pointer is
  // only ever set alongside getOrCreateProgress), but fail safe to "no
  // active walkthrough" rather than throw on a data inconsistency.
  if (!data) return null;
  const row = data.problem_walkthroughs as unknown as WalkthroughRow;
  return { walkthrough: rowToWalkthrough(row), currentStep: data.current_step as number };
}

// Problems named alongside the one that just opened (open_problem now
// accepts multiple numbers) — resolved and verified up front, same
// "never trust an unresolved reference" discipline as everything else
// here, so nothing sits in the queue waiting to be checked later.
// Dedupes against what's already queued; does not check against the
// currently-active problem (callers are expected to have already
// excluded it before calling this, since verifyProblemNumber runs per
// number regardless of active state).
export async function enqueueProblems(sessionId: string, refs: QueuedProblem[]): Promise<void> {
  if (refs.length === 0) return;
  const queue = await getQueuedProblems(sessionId);
  const existingKeys = new Set(queue.map((q) => `${q.materialId}:${q.problemNumber}`));
  const additions = refs.filter((r) => !existingKeys.has(`${r.materialId}:${r.problemNumber}`));
  if (additions.length > 0) await setQueuedProblems(sessionId, [...queue, ...additions]);
}

// Called when a queued problem becomes the active one (accepted via a
// fresh open_problem call, same as any other problem reference) — it's
// no longer "queued," it's "active," so it comes off the list rather
// than lingering to be re-offered again after this one completes too.
export async function removeFromQueue(sessionId: string, materialId: string, problemNumber: number): Promise<void> {
  const queue = await getQueuedProblems(sessionId);
  const filtered = queue.filter((q) => !(q.materialId === materialId && q.problemNumber === problemNumber));
  if (filtered.length !== queue.length) await setQueuedProblems(sessionId, filtered);
}

export async function advanceStep(sessionId: string, walkthroughId: string, newStep: number): Promise<void> {
  const db = createAdminClient();
  const { error } = await db
    .from('walkthrough_progress')
    .update({ current_step: newStep, updated_at: new Date().toISOString() })
    .eq('session_id', sessionId)
    .eq('walkthrough_id', walkthroughId);
  if (error) throw new Error(error.message);
}

export interface AdvanceStepResult {
  granted: boolean;
  newStep: number;
  // Server-authored instruction appended to the advance_step tool result
  // (Phase 2's tool-result-injection design) — an instruction delivered
  // at the exact moment it's relevant (final step reached, checkpoint
  // mismatch, next step also worth checking) is more reliable than a
  // standing system-prompt clause the model has to remember on its own.
  toolResultNote: string;
}

// The sole write path for step state (route.ts no longer computes
// `Math.max(...)` itself — that scattered logic is centralized here).
// Always targets exactly storedStep+1: monotonic by construction, since
// the caller is expected to track and re-pass the in-memory current step
// across repeated calls within the same turn (a student who demonstrates
// several steps at once triggers several tryAdvanceStep calls, in order,
// not one call jumping ahead).
//
// No server-side correctness check anymore — removed deliberately, not
// a gap. There was one (compareCheckpoint: numeric-with-tolerance,
// expression via exact string match), and a real multi-turn test run
// found it refusing every single correct answer across three separate
// problems: the delivery model naturally wraps its claim in prose
// ("The student stated: y'=...") before calling this, which a strict
// matcher will never equal the bare stored checkpoint value no matter
// how right the math is. The call was to fix the matcher; the decision
// made instead was to remove it: there are infinitely many valid ways
// to state a correct answer, chasing them with better parsing is an
// unwinnable arms race, and asking one call to both teach AND run a
// second-guessing correctness judgment on top of everything else it
// already does is more failure surface, not less. So this call is now
// the sole and final word — see buildAdvanceStepTool's description
// (src/lib/rag/prompt.ts) for the matching prompt change: the model is
// told explicitly that there is no check behind it, specifically so it
// treats calling this as a real, considered judgment rather than an
// attempt the system will catch if wrong.
//
// The empty-claim check below is unconditional and applies before
// `requiresAttempt` gets a chance to matter — a step's own requiresAttempt
// flag no longer does anything extra here as a result (every step now
// requires *some* non-empty claim, not just ones flagged requiresAttempt).
// That's an intentional side effect of closing the null-claim bug, not an
// oversight: requiresAttempt's original purpose (never advance a real
// checkpoint step with nothing behind it) is now just the universal floor
// every step gets. checkpoint itself is still generated and stored
// (WalkthroughStep/buildWalkthroughSchema, unchanged) — only its use as
// a gate here was removed — kept in case a future pass wants it back for
// something else (teacher-facing telemetry, a flagged-mismatch signal),
// not left in as an unfinished half-measure.
export async function tryAdvanceStep(
  sessionId: string,
  walkthrough: StoredWalkthrough,
  storedStep: number,
  claimedResult: string | null
): Promise<AdvanceStepResult> {
  const lastStepIndex = walkthrough.steps.length - 1;
  if (storedStep >= lastStepIndex) {
    return {
      granted: false,
      newStep: storedStep,
      toolResultNote: 'This problem is already fully complete — there is no further step to advance to.',
    };
  }

  const nextStep = storedStep + 1;
  const trimmed = claimedResult?.trim() ?? '';

  // Unconditional — a bug found in live testing let this through: a step
  // with checkpoint.kind 'none' and requiresAttempt false had *nothing*
  // gating a bare `advance_step(null)` call, so the model could advance
  // real, persisted state with zero student input behind it at all.
  // "Nothing to numerically verify" is not the same claim as "no
  // engagement required to advance" — every grant requires some
  // non-empty claimed_result, full stop. This is the only remaining
  // gate — there is no correctness check after it.
  if (trimmed.length === 0) {
    return {
      granted: false,
      newStep: storedStep,
      toolResultNote:
        "You haven't been given anything the student actually said or did for this step yet — never call advance_step without a real claimed_result behind it, even for a step with no single checkable answer. Ask what they think, or what they got, first.",
    };
  }

  await advanceStep(sessionId, walkthrough.id, nextStep);

  const toolResultNote =
    nextStep >= lastStepIndex
      ? 'This was the final step — the problem is now complete. Congratulate the student specifically on what they actually did to solve it, then offer (never require) walking back through it.'
      : "Granted. If the student's message also demonstrates the next step, call advance_step again before replying.";

  return { granted: true, newStep: nextStep, toolResultNote };
}

const MAX_COMMON_QUESTIONS_PER_STEP = 5;

function normalizeForDedup(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Cheap, no-LLM dedup — skip appending if an existing entry's trigger
// substantially overlaps the new one (checked both directions, since
// paraphrases vary in length), not just an exact-string match.
function isDuplicateTrigger(trigger: string, existing: { trigger: string }[]): boolean {
  const normalized = normalizeForDedup(trigger);
  if (!normalized) return true;
  return existing.some((e) => {
    const other = normalizeForDedup(e.trigger);
    return other.length > 0 && (other.includes(normalized) || normalized.includes(other));
  });
}

// The self-improving half of the cache: when a turn escalates to the
// strong model (route.ts), that call's answer can be folded back into
// the relevant step so the next student hitting the same gap gets it
// from the cheap model directly, without escalating again. Bounded and
// deduped so this can't grow without limit or fill up with near-
// duplicate phrasings of the same question.
export async function appendCommonQuestion(
  walkthroughId: string,
  stepIndex: number,
  entry: { trigger: string; guidance: string }
): Promise<void> {
  const db = createAdminClient();
  const { data, error } = await db.from('problem_walkthroughs').select('steps').eq('id', walkthroughId).single();
  if (error) throw new Error(error.message);

  const steps = data.steps as WalkthroughStep[];
  const step = steps.find((s) => s.index === stepIndex);
  if (!step || isDuplicateTrigger(entry.trigger, step.commonQuestions)) return;

  // Same lone-surrogate defensive sanitize as appendMessage
  // (history.ts) — this is the second, independent place raw model/
  // student text lands in a jsonb column without ever going through
  // that call site.
  const sanitizedEntry = { trigger: stripLoneSurrogates(entry.trigger), guidance: stripLoneSurrogates(entry.guidance) };
  step.commonQuestions = [...step.commonQuestions, { ...sanitizedEntry, citedLabels: [] }].slice(-MAX_COMMON_QUESTIONS_PER_STEP);

  const { error: updateError } = await db.from('problem_walkthroughs').update({ steps }).eq('id', walkthroughId);
  if (updateError) throw new Error(updateError.message);
}

// The actual leak-prevention mechanism, not a soft prompt instruction:
// full title+expression+guidance(+that step's own commonQuestions) for
// every step up to and including currentStep, only the bare title for
// the step right after it, and nothing at all for anything beyond that
// — those steps' tokens are simply never in the prompt, so no amount of
// clever prompting can extract content that was never sent.
export function buildWindowedContext(walkthrough: StoredWalkthrough, currentStep: number): string {
  const parts: string[] = [`=== Problem ===\n\n${walkthrough.problemText}`];

  for (const step of walkthrough.steps) {
    if (step.index > currentStep + 1) continue;

    if (step.index === currentStep + 1) {
      parts.push(`[Step ${step.index + 1} — coming up next, not yet reached]\n${step.title}`);
      continue;
    }

    const marker = step.index === currentStep ? ' — CURRENT STEP' : '';
    const questionsBlock =
      step.index === currentStep && step.commonQuestions.length > 0
        ? '\n\nQuestions other students have asked at this step:\n' +
          step.commonQuestions.map((q) => `Q: ${q.trigger}\nA: ${q.guidance}`).join('\n\n')
        : '';
    parts.push(
      `[Step ${step.index + 1}${marker}: ${step.title}]\nExpression: ${step.expression}\nGuidance: ${step.guidance}${questionsBlock}`
    );
  }

  return parts.join('\n\n');
}

// Escalation gets the full solution, not the windowed view — no leak
// risk for the strong model that generated this walkthrough in the
// first place.
export function buildFullContext(walkthrough: StoredWalkthrough): string {
  return buildWindowedContext(walkthrough, walkthrough.steps.length - 1);
}

// Delivery's history should only ever contain turns actually about the
// problem it's delivering right now. A session's full transcript can
// span other problems (open_problem lets a student bounce between
// several) and answer_aside digressions, none of which the model
// walking through THIS step needs — and all of which get resent, in
// full, on every single delivery call for the rest of the session if
// nothing filters them out. Each assistant turn already carries real
// attribution (material_id/problem_label, stamped at persistence time in
// route.ts) — this filters by it and keeps each surviving assistant
// turn's preceding user turn alongside it, dropping the attribution
// fields the provider call doesn't need.
export function scopeHistoryToWalkthrough(history: AttributedChatTurn[], walkthrough: StoredWalkthrough): ChatTurn[] {
  const label = `Problem ${walkthrough.problemNumber}`;
  const scoped: ChatTurn[] = [];
  for (let i = 0; i < history.length; i++) {
    const turn = history[i];
    if (turn.role !== 'assistant' || turn.materialId !== walkthrough.materialId || turn.problemLabel !== label) continue;
    const prevUser = history[i - 1];
    if (prevUser?.role === 'user') scoped.push({ role: 'user', content: prevUser.content });
    scoped.push({ role: 'assistant', content: turn.content });
  }
  return scoped;
}

