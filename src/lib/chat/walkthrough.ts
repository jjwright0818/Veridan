import { createAdminClient } from '@/lib/db/admin';
import { retrieveContext, getMaterialsByIds, extractNumberedItem, NUMBERED_ITEM_QUERY } from '@/lib/rag/retrieve';
import { generateWalkthroughComplete, type ChatModelId } from '@/lib/llm/chat';
import { buildGenerateWalkthroughInstructions } from '@/lib/llm/prompts/generate-walkthrough';
import { checkGenerationLimit, recordGeneration } from '@/lib/chat/rateLimit';
import type { WalkthroughStep } from '@/lib/rag/prompt';
import type { NameFields } from '@/lib/scrub/names';

// Cached problem walkthroughs (Step 3.17) — a strong model (Sonnet 5 /
// Terra, per the provider family the student's picker belongs to) solves
// one specific numbered problem once; the result is cached here and
// reused by every student in the class who asks about the same problem,
// not regenerated per student or per turn. Orchestration + storage only
// — the actual model calls route through src/lib/llm/chat.ts (the scrub
// chokepoint, CLAUDE.md invariant 3), never called directly from here.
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

async function getSectionMaterials(sectionId: string): Promise<{ id: string; content: string }[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('materials')
    .select('id, content')
    .eq('section_id', sectionId)
    .neq('access', 'Hidden');
  if (error) throw new Error(error.message);
  return (data ?? []).filter((m): m is { id: string; content: string } => !!m.content);
}

// Deterministic, zero-model-call resolution — the only way this feature
// ever engages. Requires the student to have named a specific numbered
// item AND to have an explicit material in scope (an attached file, or a
// main context section) — never guessed from a bare question via RAG
// similarity, which was explicitly rejected: a false match here would
// silently serve one problem's answer key for a different problem.
export async function resolveProblemReference(
  question: string,
  mainSectionId?: string,
  attachedMaterialIds: string[] = []
): Promise<ProblemReference | null> {
  const match = question.match(NUMBERED_ITEM_QUERY);
  if (!match) return null;
  const problemNumber = Number(match[1]);

  let candidates: { id: string; content: string }[] = [];
  if (attachedMaterialIds.length > 0) {
    candidates = await getMaterialsByIds(attachedMaterialIds);
  } else if (mainSectionId) {
    candidates = await getSectionMaterials(mainSectionId);
  } else {
    return null;
  }

  // Same-document consistency check, not a cross-conversation
  // similarity guess: re-extracting "problem N" from the material's own
  // static content is what actually answers "is this the right problem."
  for (const material of candidates) {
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

function rowToWalkthrough(row: WalkthroughRow): StoredWalkthrough {
  return {
    id: row.id,
    materialId: row.material_id,
    problemNumber: row.problem_number,
    problemText: row.problem_text,
    steps: row.steps,
    citations: row.citations,
  };
}

export async function getWalkthrough(
  materialId: string,
  problemNumber: number,
  providerFamily: ChatModelId
): Promise<StoredWalkthrough | null> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('problem_walkthroughs')
    .select('id, material_id, problem_number, problem_text, steps, citations')
    .eq('material_id', materialId)
    .eq('problem_number', problemNumber)
    .eq('provider_family', providerFamily)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToWalkthrough(data as WalkthroughRow) : null;
}

async function getMaterialSectionId(materialId: string): Promise<string> {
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
async function generateWalkthrough(
  classId: string,
  materialId: string,
  problemNumber: number,
  problemText: string,
  providerFamily: ChatModelId
): Promise<StoredWalkthrough> {
  const sectionId = await getMaterialSectionId(materialId);
  const context = await retrieveContext(classId, problemText, NEUTRAL_NAMES, sectionId, []);

  // Flatten every retrieved chunk into a short synthetic label — cheaper
  // for the model to cite than a full material name or id, and the
  // actual leak-prevention/fidelity mechanism: the model can only ever
  // cite something it was actually given, checked below, never trusted
  // as a bare self-report (same discipline as resolveMaterialReference
  // in src/lib/llm/chat.ts).
  const labeled: { label: string; materialId: string; materialName: string; content: string }[] = [];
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
  const { steps } = await generateWalkthroughComplete(instructions, providerFamily);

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
      provider_family: providerFamily,
      steps: cleanedSteps,
      citations,
    })
    .select('id')
    .single();

  if (error) {
    // Two students hitting a cache miss for the same problem at close to
    // the same time both generate, but only one insert can win the
    // (material_id, problem_number, provider_family) unique constraint —
    // fall back to reading what the other one stored, rather than error.
    if (error.code === '23505') {
      const existing = await getWalkthrough(materialId, problemNumber, providerFamily);
      if (existing) return existing;
    }
    throw new Error(error.message);
  }

  return { id: data.id as string, materialId, problemNumber, problemText, steps: cleanedSteps, citations };
}

// Returns null when a cache miss hits the class's daily new-generation
// cap (checkGenerationLimit) — never when a cache *hit* is available,
// and never as an error. A null here means "don't take the walkthrough
// path for this turn," not "something went wrong" — the caller
// (route.ts) falls through to ordinary chat, so the student still gets
// a real answer, just not through the cached path this once.
export async function getOrCreateWalkthrough(
  classId: string,
  ref: ProblemReference,
  providerFamily: ChatModelId
): Promise<StoredWalkthrough | null> {
  const existing = await getWalkthrough(ref.materialId, ref.problemNumber, providerFamily);
  if (existing) return existing;

  if (!(await checkGenerationLimit(classId))) return null;

  const created = await generateWalkthrough(classId, ref.materialId, ref.problemNumber, ref.problemText, providerFamily);
  await recordGeneration(classId);
  return created;
}

// One conversation can touch more than one problem over its life, so
// progress is keyed on (session, walkthrough), not a single column on
// chat_sessions. current_step is the actual windowing boundary consumed
// by buildWindowedContext below.
export async function getOrCreateProgress(sessionId: string, walkthroughId: string): Promise<number> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('walkthrough_progress')
    .select('current_step')
    .eq('session_id', sessionId)
    .eq('walkthrough_id', walkthroughId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return data.current_step as number;

  const { error: insertError } = await db
    .from('walkthrough_progress')
    .insert({ session_id: sessionId, walkthrough_id: walkthroughId, current_step: 0 });
  // Same concurrent-first-turn race as generateWalkthrough's insert — a
  // unique violation here just means the row already exists with the
  // correct starting value, not a real error.
  if (insertError && insertError.code !== '23505') throw new Error(insertError.message);
  return 0;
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

  step.commonQuestions = [...step.commonQuestions, { ...entry, citedLabels: [] }].slice(-MAX_COMMON_QUESTIONS_PER_STEP);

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
