import { createAdminClient } from '@/lib/db/admin';
import {
  submitMemoryConsolidationBatch as submitOpenAIMemoryBatch,
  retrieveMemoryConsolidationBatchResults as retrieveOpenAIMemoryBatchResults,
  getWalkthroughBatchStatus,
  ORDINARY_CHAT_MODEL,
} from '@/lib/llm/openai';
import { logLlmUsage } from '@/lib/llm/usage';
import { buildConsolidateMemoryPrompt, type ConsolidateMemoryTurn } from '@/lib/llm/prompts/consolidate-memory';
import type { StudentStruggle } from '@/lib/chat/memorySchema';
import { listPseudonymsForClass } from '@/lib/identity/admin';
import { flagDistress, resolveStudentDisplayName } from '@/lib/chat/distress';

// Nightly batched student-memory consolidation (replaces the per-turn
// struggling/topic fields dropped from live chat earlier this session).
// Mirrors walkthrough.ts's submitBatchGeneration/processBatchJob shape
// exactly — same upload-JSONL/submit/poll/download life cycle, reusing
// getWalkthroughBatchStatus directly (it's fully generic already).
//
// Luna (ORDINARY_CHAT_MODEL), not Terra — real pricing math ruled Terra
// out for this job at class-wide nightly volume (roughly $25-35/class/
// semester on Terra vs. $3-8/class/semester on Luna, against this app's
// ~$50/class/semester ceiling). See consolidate-memory.ts's header
// comment for the same reasoning.

// Struct/output caps deliberately smaller than BATCH_MAX_OUTPUT_TOKENS
// in walkthrough.ts (8192) — this output is a handful of short struggle
// entries plus a two-sentence summary, not a full worked solution.
const MEMORY_BATCH_MAX_OUTPUT_TOKENS = 2048;

// Deterministic decay threshold: a struggle whose lastObserved is older
// than this, relative to the current run's own date, gets dropped no
// matter what the LLM decided — including a run where the model never
// even saw this student's row because they had no activity that day.
// Without this, a struggle the class has simply moved past (no new
// evidence either way, ever again) would sit in `struggles` forever,
// since the LLM's own MERGE only drops something it actively judges
// resolved FROM THAT DAY'S transcript. 14 days is long enough that a
// quiet week or two (a weekend, an exam break) doesn't wrongly clear
// something real, short enough that a genuinely-abandoned struggle can't
// survive into a much later part of the course.
const STRUGGLE_STALE_AFTER_DAYS = 14;

// Never trusted to the model alone — same "verify against something real
// and structural, don't rely on a bare self-report" discipline as
// verifyProblemNumber (walkthrough.ts) for anything load-bearing on the
// teacher dashboard. asOfDateStr is the batch's own logical date
// (YYYY-MM-DD — "today" throughout consolidate-memory.ts's prompt, or
// this cron tick's own batchDate for the all-students sweep below), not
// wall-clock now() — keeps this reproducible and testable independent of
// when the job actually happens to run. A struggle with a malformed or
// missing lastObserved can't have its recency confirmed either, so it's
// dropped rather than allowed to persist unbounded by default.
//
// Exported for direct unit testing (smoke-test suite) — this is the
// deterministic backstop behind the whole decay feature, worth locking
// in with a real regression test independent of the batch plumbing
// around it.
export function filterStaleStruggles(struggles: StudentStruggle[], asOfDateStr: string): StudentStruggle[] {
  const asOf = Date.parse(`${asOfDateStr}T00:00:00Z`);
  const staleThresholdMs = STRUGGLE_STALE_AFTER_DAYS * 24 * 60 * 60 * 1000;
  return struggles.filter((s) => {
    const last = Date.parse(`${s.lastObserved}T00:00:00Z`);
    if (Number.isNaN(last)) return false;
    return asOf - last <= staleThresholdMs;
  });
}

// Runs once per nightly cron tick (called from submitMemoryConsolidationBatch
// below, itself gated by the memory_batch_jobs.batch_date unique
// constraint to once/day in normal operation) against EVERY student_memory
// row in the app, regardless of class or activity that day. This is the
// only place a student who's gone quiet — no chat activity at all, so
// never sent to the LLM, never part of any batch result — still has their
// existing struggles re-examined against the clock. Without this sweep,
// the write-time filter applied to the LLM's own output in
// processMemoryConsolidationJob would only ever catch students active
// that specific day, leaving a truly inactive student's old struggles to
// persist unbounded — exactly the gap this whole fix exists to close.
async function decayStaleStrugglesForAllStudents(asOfDateStr: string): Promise<void> {
  const db = createAdminClient();
  const { data: rows, error } = await db.from('student_memory').select('class_id, owner_code, struggles');
  if (error) throw new Error(error.message);

  for (const row of rows ?? []) {
    const struggles = (row.struggles as StudentStruggle[] | null) ?? [];
    if (struggles.length === 0) continue;
    const filtered = filterStaleStruggles(struggles, asOfDateStr);
    if (filtered.length === struggles.length) continue; // nothing decayed — skip the write
    const { error: updateError } = await db
      .from('student_memory')
      .update({ struggles: filtered })
      .eq('class_id', row.class_id as string)
      .eq('owner_code', row.owner_code as string);
    if (updateError) throw new Error(updateError.message);
  }
}

interface DailyGroup {
  classId: string;
  ownerCode: string;
  turns: ConsolidateMemoryTurn[];
}

function utcDayWindow(batchDate: Date): { start: string; end: string; dateStr: string } {
  const start = new Date(Date.UTC(batchDate.getUTCFullYear(), batchDate.getUTCMonth(), batchDate.getUTCDate()));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString(), dateStr: start.toISOString().slice(0, 10) };
}

// Two-step query pattern (sessions, then messages), same shape as
// insights.ts's getStruggleInsights — just across every class at once
// (not scoped to one), since the nightly job covers the whole app in a
// single batch submission. owner_role = 'student' only — teacher preview
// conversations must never feed this the same way they're excluded from
// the teacher-facing insights view itself.
async function selectDailyMessages(batchDate: Date): Promise<Map<string, DailyGroup>> {
  const { start, end } = utcDayWindow(batchDate);
  const db = createAdminClient();

  const { data: sessions, error: sessionsError } = await db
    .from('chat_sessions')
    .select('id, class_id, owner_code')
    .eq('owner_role', 'student');
  if (sessionsError) throw new Error(sessionsError.message);

  const sessionMap = new Map((sessions ?? []).map((s) => [s.id as string, { classId: s.class_id as string, ownerCode: s.owner_code as string }]));
  const sessionIds = [...sessionMap.keys()];
  const grouped = new Map<string, DailyGroup>();
  if (sessionIds.length === 0) return grouped;

  const { data: messages, error } = await db
    .from('chat_messages')
    .select('session_id, role, content, material_id, problem_label, created_at')
    .in('session_id', sessionIds)
    .gte('created_at', start)
    .lt('created_at', end)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);

  for (const m of messages ?? []) {
    const sess = sessionMap.get(m.session_id as string);
    if (!sess) continue;
    const key = `${sess.classId}:${sess.ownerCode}`;
    const entry = grouped.get(key) ?? { classId: sess.classId, ownerCode: sess.ownerCode, turns: [] };
    entry.turns.push({
      role: m.role as 'user' | 'assistant',
      content: m.content as string,
      materialId: m.material_id as string | null,
      problemLabel: m.problem_label as string | null,
    });
    grouped.set(key, entry);
  }
  return grouped;
}

// Same query pipeline.ts already uses to build extract-material.ts's
// existingTopics (class-wide, via the sections join — materials has no
// class_id column of its own). One query per class rather than a single
// `.in('sections.class_id', classIds)` call — this mirrors the one
// proven-working shape already in the codebase instead of a batched
// variant that's never actually been run against the nested-join filter.
async function getCanonicalTopicsForClass(classId: string): Promise<string[]> {
  const db = createAdminClient();
  const { data: topicRows, error } = await db
    .from('materials')
    .select('topics, sections!inner(class_id)')
    .eq('sections.class_id', classId);
  if (error) throw new Error(error.message);
  return [...new Set((topicRows ?? []).flatMap((m) => (m.topics as string[] | null) ?? []))].sort();
}

export interface MemoryBatchSubmission {
  batchId: string;
  studentCount: number;
}

// Selects every student with >=1 chat_messages row (any role) in the
// given UTC calendar day, fetches each one's existing student_memory row
// (if any) + that day's messages, builds one prompt per student, and
// submits ALL of them as a single JSONL batch — one file, many requests,
// same shape as submitBatchGeneration's one-file-many-problems batch.
// Returns null when there's nothing to submit (no student activity that
// day) or when a batch for this date was already submitted (23505 on
// memory_batch_jobs.batch_date — the retried/duplicate-cron-invocation
// guard, same idempotency posture as rateLimit.ts's recordUsage/
// recordGeneration).
export async function submitMemoryConsolidationBatch(batchDate: Date): Promise<MemoryBatchSubmission | null> {
  const { dateStr } = utcDayWindow(batchDate);

  // Runs unconditionally, before the no-activity early return below — an
  // app-wide zero-activity day must not skip the decay clock for
  // students who were already inactive coming into it.
  await decayStaleStrugglesForAllStudents(dateStr);

  const grouped = await selectDailyMessages(batchDate);
  if (grouped.size === 0) return null;

  const db = createAdminClient();
  const classIds = [...new Set([...grouped.values()].map((g) => g.classId))];
  const { data: existingRows, error: existingError } = await db
    .from('student_memory')
    .select('class_id, owner_code, struggles')
    .in('class_id', classIds);
  if (existingError) throw new Error(existingError.message);
  const existingMap = new Map(
    (existingRows ?? []).map((r) => [`${r.class_id}:${r.owner_code}`, r.struggles as StudentStruggle[]])
  );

  // One canonical-topic fetch per class, not per student — every student
  // in the same class shares the same topic vocabulary.
  const canonicalTopicsByClass = new Map<string, string[]>(
    await Promise.all(classIds.map(async (classId) => [classId, await getCanonicalTopicsForClass(classId)] as const))
  );

  const requests: { customId: string; instructions: string }[] = [];
  for (const [key, group] of grouped) {
    const existing = existingMap.get(key) ?? null;
    const canonicalTopics = canonicalTopicsByClass.get(group.classId) ?? [];
    const instructions = buildConsolidateMemoryPrompt(existing, canonicalTopics, dateStr, group.turns);
    requests.push({ customId: key, instructions });
  }

  const batchId = await submitOpenAIMemoryBatch(requests, MEMORY_BATCH_MAX_OUTPUT_TOKENS);

  const { error: insertError } = await db.from('memory_batch_jobs').insert({
    batch_date: dateStr,
    openai_batch_id: batchId,
    student_count: requests.length,
    status: 'validating',
  });
  if (insertError) {
    // Already submitted for this date (a retried/duplicate cron
    // invocation) — not an error, just a clean no-op. The real batch
    // this raced against is already tracked under its own row.
    if (insertError.code === '23505') return null;
    throw new Error(insertError.message);
  }

  return { batchId, studentCount: requests.length };
}

export interface MemoryConsolidationProcessResult {
  status: string;
  updated: number;
  failed: { customId: string; error: string }[];
}

// Checks a submitted job's status and, if OpenAI has finished it, writes
// every successfully generated result into student_memory — the real
// MERGE this whole feature exists for (see consolidate-memory.ts): each
// upsert REPLACES the stored struggles array with the model's revised,
// merged output, it does not append to it.
//
// Gap fix, explicitly NOT copied forward from processBatchJob
// (walkthrough.ts), which has no guard against being called twice on an
// already-completed job (double-logs llm_usage if it is) — this checks
// job.status === 'completed' and returns immediately, before ever
// touching the OpenAI API or logging usage again.
export async function processMemoryConsolidationJob(jobId: string): Promise<MemoryConsolidationProcessResult> {
  const db = createAdminClient();
  const { data: job, error } = await db
    .from('memory_batch_jobs')
    .select('id, batch_date, openai_batch_id, status')
    .eq('id', jobId)
    .single();
  if (error) throw new Error(error.message);

  if (job.status === 'completed') {
    return { status: 'completed', updated: 0, failed: [] };
  }

  const { status, outputFileId } = await getWalkthroughBatchStatus(job.openai_batch_id as string);
  if (status !== job.status) {
    await db.from('memory_batch_jobs').update({ status }).eq('id', jobId);
  }

  if (status !== 'completed' || !outputFileId) {
    return { status, updated: 0, failed: [] };
  }

  const results = await retrieveOpenAIMemoryBatchResults(outputFileId);
  const batchDateStr = job.batch_date as string;
  let updated = 0;
  const failed: { customId: string; error: string }[] = [];

  for (const result of results) {
    // Logged unconditionally, before either failure branch below — usage
    // reflects real billing regardless of whether the result went on to
    // parse/store successfully, same discipline as processBatchJob's own
    // logLlmUsage call (walkthrough.ts).
    void logLlmUsage('consolidateStudentMemory', 'openai', ORDINARY_CHAT_MODEL, null, result.usage);

    if (result.error || !result.output) {
      failed.push({ customId: result.customId, error: result.error ?? 'Unknown batch error' });
      continue;
    }

    const sepIndex = result.customId.indexOf(':');
    const classId = sepIndex > -1 ? result.customId.slice(0, sepIndex) : '';
    const ownerCode = sepIndex > -1 ? result.customId.slice(sepIndex + 1) : '';
    if (!classId || !ownerCode) {
      failed.push({ customId: result.customId, error: 'Malformed custom_id.' });
      continue;
    }

    // Deterministic post-filter on the LLM's own merged output, applied
    // right before it's written — regardless of what the model decided
    // to keep, a struggle already stale as of this batch's own date
    // never makes it into student_memory. See STRUGGLE_STALE_AFTER_DAYS.
    const struggles = filterStaleStruggles(result.output.struggles, batchDateStr);

    // Nightly student-safety backstop (src/lib/chat/distress.ts) — fired
    // BEFORE the student_memory upsert below so a failure in that upsert
    // can never suppress an already-detected distress flag. Always
    // 'nightly' source and always confirmed when set: unlike the
    // real-time Tier B path, there's no live standalone follow-up call to
    // hand an ambiguous read off to here (this stays one call, per the
    // design) — the model's own distressFlag IS the final word for this
    // path, calibrated in the prompt to lean toward flagging when unsure.
    if (result.output.distressFlag) {
      const studentDisplayName = await resolveStudentDisplayName(classId, ownerCode);
      await flagDistress({
        classId,
        ownerCode,
        sessionId: null,
        source: 'nightly',
        studentDisplayName,
        triggerExcerpt: null,
        reasoning: result.output.distressReasoning || null,
      });
    }

    const { error: upsertError } = await db.from('student_memory').upsert(
      {
        class_id: classId,
        owner_code: ownerCode,
        struggles,
        teacher_summary: result.output.teacherSummary || null,
        last_consolidated_date: batchDateStr,
        last_message_at: new Date().toISOString(),
      },
      { onConflict: 'class_id,owner_code' }
    );
    if (upsertError) {
      failed.push({ customId: result.customId, error: upsertError.message });
      continue;
    }
    updated += 1;
  }

  await db
    .from('memory_batch_jobs')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('id', jobId);

  return { status: 'completed', updated, failed };
}

// ===== Teacher dashboard engagement snapshot (read-only) =====
//
// Everything below is pure SELECT/aggregation for the teacher analytics
// dashboard — nothing here writes to student_memory or touches the
// nightly batch submission/processing pipeline above. Deliberately kept
// in this module rather than a new file: it's the same "read
// student_memory, join it against the roster" shape as insights.ts,
// just keyed on struggles.topic + last_message_at instead of
// materialId/problem-level detail.

const SEVERITY_RANK: Record<StudentStruggle['severity'], number> = { severe: 3, moderate: 2, mild: 1 };
const CONFIDENCE_RANK: Record<StudentStruggle['confidence'], number> = { high: 3, medium: 2, low: 1 };

// A week of zero activity is the inactivity bar. Chosen over something
// shorter (a couple of days would flag anyone who skipped a weekend) or
// longer (two-plus weeks is too stale for a dashboard meant to catch a
// student who's quietly disengaged before it's a whole unit too late) —
// one week is the same order of magnitude as insights.ts's own 7-day
// "struggles this week" recency window, so "recently active" reads
// consistently across both teacher-facing surfaces. Documented here
// rather than derived from anything configurable — a judgment call, not
// a value with a principled source.
const INACTIVITY_DAYS = 7;

function isStale(lastMessageAt: string | null): boolean {
  if (!lastMessageAt) return true;
  return Date.now() - new Date(lastMessageAt).getTime() > INACTIVITY_DAYS * 24 * 60 * 60 * 1000;
}

// Highest severity wins; severity ties broken by confidence; any
// remaining tie broken by which was most recently actually observed
// (arbitrary but deterministic, and the most defensible of the
// remaining options — "still live and recent" over "still live but
// stale"). Per Task 3: severe > moderate > mild, high > medium > low.
// Exported for reuse by the student-facing starter-topics endpoint
// (src/lib/chat/starterTopics.ts) — same tie-break must decide which
// struggle a student sees surfaced as their "biggest struggle" starter
// card as decides which one the teacher dashboard shows as primary.
// Don't let these two pickers drift apart.
export function pickPrimaryStruggle(struggles: StudentStruggle[]): StudentStruggle | null {
  if (struggles.length === 0) return null;
  return [...struggles].sort((a, b) => {
    const bySeverity = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (bySeverity !== 0) return bySeverity;
    const byConfidence = CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence];
    if (byConfidence !== 0) return byConfidence;
    return (b.lastObserved || '').localeCompare(a.lastObserved || '');
  })[0];
}

// Deliberate confidence-exclusion decision (dashboard overhaul,
// alert-fatigue finding): a struggle the model itself flagged 'low'
// confidence must never drive any TOP-LEVEL aggregate surface — the
// donut's primary-struggle pick, the bar chart's topic-reach counts, the
// severity/trend facet counts, or the roster's default status column —
// because a shaky flag sitting next to real ones on the "act on this"
// surface is exactly the erosion-of-trust mechanism the alert-fatigue
// research warns about. It MUST still survive into the full per-student
// `struggles` array shipped below (see EngagementStruggle) so a teacher
// who drills into one student keeps real transparency into everything
// the model recorded, low-confidence included.
//
// Applying this filter BEFORE pickPrimaryStruggle (rather than changing
// pickPrimaryStruggle itself) is deliberate: that function is shared with
// starterTopics.ts's student-facing "your biggest struggle" card, which
// this dashboard-only exclusion must not affect.
//
// A student whose only struggles are low-confidence therefore falls
// through to onpar/inactive below (via primary === null) — a chosen
// outcome, not an accident: "no actionable struggle right now" is the
// correct thing to show on the aggregate surface even though the raw
// row isn't empty. The drill-down view still shows the low-confidence
// entry for anyone who looks.
function qualifyingStruggles(struggles: StudentStruggle[]): StudentStruggle[] {
  return struggles.filter((s) => s.confidence !== 'low');
}

// TREND_WEIGHT dominates SEVERITY_RANK (×10) by design — see the header
// comment on getClassEngagementSnapshot's priorityScore field. Matches
// the worked example given for this feature exactly: new+severe >
// new+moderate > persisting+severe > ... > improving anything. Trend
// tier always wins over severity tier; severity only breaks ties within
// the same trend.
const TREND_WEIGHT: Record<StudentStruggle['trend'], number> = { new: 3, persisting: 2, improving: 1 };

function priorityScoreFor(struggle: StudentStruggle | null): number {
  if (!struggle) return 0;
  return TREND_WEIGHT[struggle.trend] * 10 + SEVERITY_RANK[struggle.severity];
}

// Struggle entry as shipped to the dashboard frontend — same shape as
// StudentStruggle plus a resolved material name, so the student detail
// drawer can show "Homework 4" instead of a bare uuid without a second
// round trip. materialName is null both when materialId is null and when
// the id no longer resolves (deleted material).
export type EngagementStruggle = StudentStruggle & { materialName: string | null };

export interface StudentEngagementRow {
  ownerCode: string;
  name: string;
  // 'struggling' whenever a QUALIFYING (non-low-confidence) struggle
  // exists, regardless of recent activity — an old-but-still-live
  // struggle is still shown as such; the on-par/inactive distinction
  // (Task 3 item 5) only ever applies to the otherwise-ambiguous
  // no-qualifying-struggle case.
  status: 'struggling' | 'onpar' | 'inactive';
  primaryTopic: string | null;
  primarySeverity: StudentStruggle['severity'] | null;
  primaryConfidence: StudentStruggle['confidence'] | null;
  primaryEvidenceNote: string | null; // surfaced so the roster/drawer can show reasoning one click from the flag
  severityRank: number; // 0 for onpar/inactive, 1-3 for mild-severe — plain number so the roster table can sort on it directly
  trend: StudentStruggle['trend'] | null;
  // Trend-aware default sort key (item 5) — combines trend + severity so
  // a newly-emerging severe struggle outranks a long-persisting mild one.
  // 0 for onpar/inactive (always sorts below any real struggle).
  priorityScore: number;
  teacherSummary: string | null;
  lastMessageAt: string | null;
  // FULL struggles list (up to MAX_STRUGGLES=8), low-confidence entries
  // included — the roster/aggregate fields above are deliberately
  // narrowed to the primary QUALIFYING struggle only; this is the raw
  // data behind the student detail drawer drill-down.
  struggles: EngagementStruggle[];
}

export interface TopicReach {
  topic: string;
  studentCount: number;
}

export interface SeverityFacet {
  severity: StudentStruggle['severity'];
  studentCount: number;
}

export interface TrendFacet {
  trend: StudentStruggle['trend'];
  studentCount: number;
}

export interface ClassEngagementSnapshot {
  students: StudentEngagementRow[];
  // One entry per student (Task 3 item 1: pie/donut) — label is either a
  // struggle topic (that student's PRIMARY QUALIFYING struggle only), "On
  // track", or "Inactive".
  pieSlices: { label: string; count: number }[];
  // Total reach per topic across every student's QUALIFYING struggles
  // (confidence != 'low'), not just primaries (Task 3 item 2: bar chart)
  // — a student can be counted under more than one topic here, unlike
  // pieSlices. Doubles as the topic FACET list for the roster filter bar
  // (same counts, same data — one source, so the bar chart and the
  // topic picklist can never drift apart).
  topicReach: TopicReach[];
  // topicReach[0]'s own topic, or null if nothing to report — read
  // directly off the bar data above rather than computed separately, so
  // this line can never name a different topic than the bar chart shows
  // as the top bar (Task 3 item 3).
  topStruggleTopic: string | null;
  // Fixed 3-entry vocabularies (always all three, count 0 included) so
  // the filter bar's severity/trend chips never appear/disappear as data
  // changes shape — unlike topics, these domains are small and known
  // ahead of time.
  severityFacets: SeverityFacet[];
  trendFacets: TrendFacet[];
}

// class_id lives on `enrollments`/`student_memory` (main DB); names live
// in the identity project (pseudonyms) — same two-project bridge as the
// roster endpoint (src/app/api/classes/[id]/roster/route.ts), just
// without that route's teacher-entry row (this snapshot is students
// only) or the joined_at column (not needed here).
//
// The roster shown here is the UNION of currently-enrolled student codes
// and every owner_code with a student_memory row for this class, not
// enrollments alone — a student removed from the roster
// (roster/[code]/route.ts's DELETE only removes the enrollments row,
// never the student_memory row behind it) still has real, previously-
// recorded struggle history a teacher may want visible here. A code with
// no matching pseudonym (removed, or — as with this app's seeded
// fake-student test data for student_memory — never enrolled through the
// normal join flow at all) falls back to displaying the bare owner_code
// as its name rather than a generic placeholder every such row would
// share.
export async function getClassEngagementSnapshot(classId: string): Promise<ClassEngagementSnapshot> {
  const db = createAdminClient();
  const [{ data: enrollments, error: enrollError }, { data: memoryRows, error: memoryError }, identities] = await Promise.all([
    db.from('enrollments').select('student_code').eq('class_id', classId),
    db.from('student_memory').select('owner_code, struggles, teacher_summary, last_message_at').eq('class_id', classId),
    listPseudonymsForClass(classId),
  ]);
  if (enrollError) throw new Error(enrollError.message);
  if (memoryError) throw new Error(memoryError.message);

  const studentCodes = [
    ...new Set([...(enrollments ?? []).map((e) => e.student_code as string), ...(memoryRows ?? []).map((r) => r.owner_code as string)]),
  ];

  const nameByCode = new Map(identities.map((p) => [p.code, p.name]));
  const memoryByCode = new Map(
    (memoryRows ?? []).map((r) => [
      r.owner_code as string,
      {
        struggles: (r.struggles as StudentStruggle[] | null) ?? [],
        teacherSummary: (r.teacher_summary as string | null) || null,
        lastMessageAt: r.last_message_at as string | null,
      },
    ])
  );

  // Resolved once, up front, across every student's FULL struggle list
  // (low-confidence included — the drill-down drawer needs a name for
  // those too) so the per-student map below is a plain lookup rather
  // than N one-off queries. Same shape as insights.ts's own materialNames
  // map for the same reason.
  const allMaterialIds = [
    ...new Set([...memoryByCode.values()].flatMap((m) => m.struggles.map((s) => s.materialId).filter((id): id is string => !!id))),
  ];
  let materialNameById = new Map<string, string>();
  if (allMaterialIds.length > 0) {
    const { data: materials, error: materialsError } = await db.from('materials').select('id, name').in('id', allMaterialIds);
    if (materialsError) throw new Error(materialsError.message);
    materialNameById = new Map((materials ?? []).map((m) => [m.id as string, m.name as string]));
  }

  const students: StudentEngagementRow[] = studentCodes.map((code) => {
    // A student enrolled but never yet consolidated (no student_memory
    // row at all — brand new, or joined after the last nightly run) has
    // no struggles on record and no last_message_at, which correctly
    // falls out as "Inactive" below rather than "On track" — the whole
    // point of this flag is to not mistake never-engaged for doing fine.
    const memory = memoryByCode.get(code) ?? { struggles: [], teacherSummary: null, lastMessageAt: null };
    // Aggregate fields (status/primary*/severityRank/trend/priorityScore)
    // are all derived from the QUALIFYING subset only — see
    // qualifyingStruggles's header comment. `struggles` below stays the
    // unfiltered full list for drill-down.
    const primary = pickPrimaryStruggle(qualifyingStruggles(memory.struggles));
    const status: StudentEngagementRow['status'] = primary ? 'struggling' : isStale(memory.lastMessageAt) ? 'inactive' : 'onpar';
    return {
      ownerCode: code,
      name: nameByCode.get(code) ?? code,
      status,
      primaryTopic: primary?.topic ?? null,
      primarySeverity: primary?.severity ?? null,
      primaryConfidence: primary?.confidence ?? null,
      primaryEvidenceNote: primary?.evidenceNote || null,
      severityRank: primary ? SEVERITY_RANK[primary.severity] : 0,
      trend: primary?.trend ?? null,
      priorityScore: priorityScoreFor(primary),
      teacherSummary: memory.teacherSummary,
      lastMessageAt: memory.lastMessageAt,
      struggles: memory.struggles.map((s) => ({ ...s, materialName: s.materialId ? materialNameById.get(s.materialId) ?? null : null })),
    };
  });

  const pieCounts = new Map<string, number>();
  for (const s of students) {
    const label = s.status === 'struggling' ? s.primaryTopic! : s.status === 'inactive' ? 'Inactive' : 'On track';
    pieCounts.set(label, (pieCounts.get(label) ?? 0) + 1);
  }
  const pieSlices = [...pieCounts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  const topicStudents = new Map<string, Set<string>>();
  const severityStudents = new Map<StudentStruggle['severity'], Set<string>>();
  const trendStudents = new Map<StudentStruggle['trend'], Set<string>>();
  for (const code of studentCodes) {
    const memory = memoryByCode.get(code);
    if (!memory) continue;
    // All three facet dimensions (topic/severity/trend) — and the bar
    // chart's topic-reach counts, same map — are built from the same
    // QUALIFYING subset as the roster's status column, per the
    // confidence-exclusion decision. A low-confidence struggle is real
    // data (visible in that student's drawer) but never moves an
    // aggregate count.
    for (const struggle of qualifyingStruggles(memory.struggles)) {
      const topicSet = topicStudents.get(struggle.topic) ?? new Set<string>();
      topicSet.add(code);
      topicStudents.set(struggle.topic, topicSet);

      const severitySet = severityStudents.get(struggle.severity) ?? new Set<string>();
      severitySet.add(code);
      severityStudents.set(struggle.severity, severitySet);

      const trendSet = trendStudents.get(struggle.trend) ?? new Set<string>();
      trendSet.add(code);
      trendStudents.set(struggle.trend, trendSet);
    }
  }
  const topicReach = [...topicStudents.entries()]
    .map(([topic, set]) => ({ topic, studentCount: set.size }))
    .sort((a, b) => b.studentCount - a.studentCount);

  // Fixed order (not count-sorted) — these are small, known-ahead-of-time
  // vocabularies, so a stable severe->mild / new->improving order reads
  // better as filter chips than one that reshuffles as counts change.
  const severityFacets: SeverityFacet[] = (['severe', 'moderate', 'mild'] as const).map((severity) => ({
    severity,
    studentCount: severityStudents.get(severity)?.size ?? 0,
  }));
  const trendFacets: TrendFacet[] = (['new', 'persisting', 'improving'] as const).map((trend) => ({
    trend,
    studentCount: trendStudents.get(trend)?.size ?? 0,
  }));

  return {
    students,
    pieSlices,
    topicReach,
    topStruggleTopic: topicReach[0]?.topic ?? null,
    severityFacets,
    trendFacets,
  };
}
