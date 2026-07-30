import { createAdminClient } from '@/lib/db/admin';
import { retrieveContext, getMaterialsByIds, extractNumberedItem, findLikelyMaterials } from '@/lib/rag/retrieve';
import { generateWalkthroughComplete } from '@/lib/llm/chat';
import { buildGenerateWalkthroughInstructions } from '@/lib/llm/prompts/generate-walkthrough';
import { checkGenerationLimit, recordGeneration } from '@/lib/chat/rateLimit';
import type { WalkthroughStep, WalkthroughCheckpoint } from '@/lib/rag/prompt';
import type { NameFields } from '@/lib/scrub/names';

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

  // Class-wide discovery — reached only when nothing explicit was in
  // scope (or it didn't contain this number) and there was no active
  // walkthrough's material to fall back to either. The router already
  // decided this message names a real problem number before this
  // function was ever called, so there's no additional gate to check
  // here; this is that decision's actual payoff.
  const discovered = await findLikelyMaterials(classId, message, names);
  for (const material of discovered) {
    if (candidates.some((c) => c.id === material.id)) continue;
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
async function generateWalkthrough(
  classId: string,
  materialId: string,
  problemNumber: number,
  problemText: string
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
  const { steps } = await generateWalkthroughComplete(instructions);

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
    // reading what the other one stored, rather than error.
    if (error.code === '23505') {
      const existing = await getWalkthrough(materialId, problemNumber);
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
export async function getOrCreateWalkthrough(classId: string, ref: ProblemReference): Promise<StoredWalkthrough | null> {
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

// Whatever problem walkthrough this session most recently touched, if
// any — the router's entry point (route.ts) for deciding whether a turn
// is continuing something already in progress, replacing the old
// regex's re-match-every-turn approach. No longer scoped to a provider
// family (cost refactor Phase 1) — a single canonical walkthrough is
// shared across every student regardless of which model they picked, so
// switching models mid-conversation no longer orphans an in-progress
// walkthrough the way it used to.
export async function getActiveProgressForSession(
  sessionId: string
): Promise<{ walkthrough: StoredWalkthrough; currentStep: number } | null> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('walkthrough_progress')
    .select('current_step, problem_walkthroughs!inner(id, material_id, problem_number, problem_text, steps, citations)')
    .eq('session_id', sessionId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data.problem_walkthroughs as unknown as WalkthroughRow;
  return { walkthrough: rowToWalkthrough(row), currentStep: data.current_step as number };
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

function normalizeExpression(s: string): string {
  return s.replace(/\s+/g, '').toLowerCase();
}

// v1 comparison, per the cost-refactor plan's own stated scope: numeric
// with tolerance, expression via string-normalized equality (no CAS/
// algebraic-equivalence checking). 'none' always accepts — there's
// nothing to check.
export function compareCheckpoint(checkpoint: WalkthroughCheckpoint, claimedResult: string): boolean {
  if (checkpoint.kind === 'none') return true;
  if (checkpoint.kind === 'numeric') {
    if (checkpoint.value === null) return false;
    const claimed = Number.parseFloat(claimedResult.replace(/,/g, ''));
    const expected = Number.parseFloat(checkpoint.value);
    if (Number.isNaN(claimed) || Number.isNaN(expected)) return false;
    return Math.abs(claimed - expected) <= (checkpoint.tolerance ?? 0);
  }
  if (checkpoint.value === null) return false;
  return normalizeExpression(claimedResult) === normalizeExpression(checkpoint.value);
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
// The empty-claim check below is unconditional and applies before
// `requiresAttempt` gets a chance to matter — a step's own requiresAttempt
// flag no longer does anything extra here as a result (every step now
// requires *some* non-empty claim, not just ones flagged requiresAttempt).
// That's an intentional side effect of closing the null-claim bug, not an
// oversight: requiresAttempt's original purpose (never advance a real
// checkpoint step with nothing behind it) is now just the universal floor
// every step gets. The field is still generated/stored and may be worth
// surfacing to the delivery prompt later as a tone hint ("be more
// insistent here"), but it's not consumed for gating anymore.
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
  const step = walkthrough.steps[nextStep];
  const trimmed = claimedResult?.trim() ?? '';

  // Unconditional — a bug found in live testing let this through: a step
  // with checkpoint.kind 'none' and requiresAttempt false had *nothing*
  // gating a bare `advance_step(null)` call, so the model could advance
  // real, persisted state with zero student input behind it at all.
  // "Nothing to numerically verify" is not the same claim as "no
  // engagement required to advance" — every grant requires some
  // non-empty claimed_result, full stop, before either of the more
  // specific checks below even run.
  if (trimmed.length === 0) {
    return {
      granted: false,
      newStep: storedStep,
      toolResultNote:
        "You haven't been given anything the student actually said or did for this step yet — never call advance_step without a real claimed_result behind it, even for a step with no single checkable answer. Ask what they think, or what they got, first.",
    };
  }

  if (step.checkpoint.kind !== 'none' && !compareCheckpoint(step.checkpoint, trimmed)) {
    return {
      granted: false,
      newStep: storedStep,
      toolResultNote:
        "That doesn't match the expected result for this step. Coach the student toward it — don't advance, and don't reveal the expected answer outright.",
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

