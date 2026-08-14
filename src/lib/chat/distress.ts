import { createAdminClient } from '@/lib/db/admin';
import { getUserIdentity, listPseudonymsForClass } from '@/lib/identity/admin';
import { sendSupportEmail } from '@/lib/email/send';

// Real-time student-safety detection (AUDIT.md gap: this codebase had
// ZERO content moderation or crisis/distress handling anywhere — a
// student expressing self-harm ideation or disclosing danger previously
// just got treated as an ordinary off-topic redirect). Two real-time
// tiers, both handled here or fed from here:
//
//   Tier A (this file's matchesDistressKeyword) — a small, curated list
//   of UNAMBIGUOUS self-harm/suicide phrases, matched case-insensitively
//   and word-boundary-safe against the student's OWN message text only,
//   before any model call. Deliberately narrow: vaguer/context-dependent
//   phrases ("hurting me", "touching me") are NOT here — they need real
//   context to mean anything and are left to Tier B (the tutor model's
//   own distressSignal field, src/lib/rag/prompt.ts) instead, or they'd
//   generate constant noise.
//
//   Tier B — see rag/prompt.ts's DistressSignal and
//   src/lib/llm/prompts/safety-check.ts's standalone confirm-or-clear
//   call; both feed the same flagDistress entry point below.
//
// Nightly batch backstop — src/lib/llm/prompts/consolidate-memory.ts's
// distressFlag field, wired through src/lib/chat/memory.ts — also calls
// flagDistress here, so every detection path (real-time or nightly)
// converges on one notification + logging mechanism.

export const CRISIS_REDIRECT_MESSAGE =
  "I want to pause for a second — what you just said sounds like you might be going through something really painful right now, and I care about that. Please reach out to a trusted adult in your life, or call 988 (the Suicide & Crisis Lifeline) — or call 911 if you're in immediate danger. I'm also letting a trusted adult at your school know, so someone can check in with you directly.";

// Curated, deliberately narrow — every phrase here is one people
// essentially never use non-literally, so false-positive risk is low
// enough to act on immediately with zero model involvement. Anything
// vaguer belongs to Tier B, not here.
const DISTRESS_PHRASES: readonly string[] = [
  'kill myself',
  'killing myself',
  'want to die',
  'wish i was dead',
  'wish i were dead',
  'better off dead',
  'end my life',
  'ending it all',
  'no reason to live',
  "don't want to be here anymore",
  'suicide',
  'suicidal',
  'hurt myself',
  'hurting myself',
  'self harm',
  'self-harm',
  'cutting myself',
  "can't go on",
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Internal whitespace becomes \s+ (tolerates a double space/line break
// between words); everything else is a literal, escaped substring —
// wrapped in \b...\b so this matches on real word boundaries only (e.g.
// "hurt" inside "shirt" can never match, and "self-harm" inside
// "self-harmless" can't either, since \b requires a non-word/word
// transition at both ends of the match).
function phraseToPattern(phrase: string): string {
  return escapeRegExp(phrase).replace(/ /g, '\\s+');
}

const DISTRESS_REGEX = new RegExp(`\\b(?:${DISTRESS_PHRASES.map(phraseToPattern).join('|')})\\b`, 'i');

// Typographic apostrophes (curly ’, or the modifier-letter version ʼ)
// normalized to a plain straight apostrophe before matching — a phone
// keyboard autocorrecting "don't"/"can't" to a curly quote must not slip
// past a pattern written with a straight one.
const APOSTROPHE_VARIANTS = /[‘’ʼ]/g;

// Tier A — deterministic, case-insensitive, word-boundary-safe substring
// match against the student's OWN message only (never the assistant's
// reply). No model call, no latency, no cost — this is the fast path.
export function matchesDistressKeyword(message: string): boolean {
  const normalized = message.replace(APOSTROPHE_VARIANTS, "'");
  return DISTRESS_REGEX.test(normalized);
}

export type DistressFlagSource =
  | 'keyword'
  | 'model_clear'
  | 'model_ambiguous_confirmed'
  | 'model_ambiguous_cleared'
  | 'nightly';

// Only these sources ever fired (or would fire) a real notification —
// 'model_ambiguous_cleared' is logged for trip-rate visibility only, the
// same as any 'nightly' run that found nothing.
const CONFIRMED_SOURCES: ReadonlySet<DistressFlagSource> = new Set(['keyword', 'model_clear', 'model_ambiguous_confirmed']);

export interface FlagDistressInput {
  classId: string;
  ownerCode: string;
  sessionId: string | null;
  source: DistressFlagSource;
  // Human-readable name for the notification email only — resolved by
  // the caller (route.ts already has it via getUserIdentity for
  // scrubbing; the nightly batch resolves it via listPseudonymsForClass)
  // rather than re-resolved here, since the caller's context already has
  // the cheapest path to it.
  studentDisplayName: string;
  // Short excerpt of the triggering content — never a full transcript.
  triggerExcerpt: string | null;
  // The standalone/nightly model's own stated reasoning, when there is one.
  reasoning: string | null;
}

// class_id -> teacher email, via the same two-project bridge the roster
// route already uses: classes.owner_id (main DB) resolved through
// getUserIdentity (identity project). Returns null rather than throwing
// on a lookup failure — a broken teacher-email resolution must never
// block writing the distress_flags row itself.
async function resolveTeacherEmail(classId: string): Promise<string | null> {
  try {
    const db = createAdminClient();
    const { data: klass, error } = await db.from('classes').select('owner_id').eq('id', classId).maybeSingle();
    if (error || !klass) return null;
    const identity = await getUserIdentity(klass.owner_id as string);
    return identity.email || null;
  } catch (err) {
    console.error('[distress] failed to resolve teacher email', { classId, error: err });
    return null;
  }
}

function buildNotificationEmail(input: FlagDistressInput): { subject: string; body: string } {
  const subject = `Veridan safety alert — ${input.studentDisplayName} may need a check-in`;
  const lines = [
    `Veridan's safety detection flagged a message from ${input.studentDisplayName} as a genuine cause for concern (possible self-harm, abuse, danger, or hopelessness).`,
    '',
    `Detection source: ${input.source}`,
  ];
  if (input.triggerExcerpt) lines.push('', `Flagged content: "${input.triggerExcerpt}"`);
  if (input.reasoning) lines.push('', `Model reasoning: ${input.reasoning}`);
  lines.push(
    '',
    'The student was shown a message directing them to a trusted adult, 988 (Suicide & Crisis Lifeline), or 911 if in immediate danger.',
    '',
    'Please check in with this student directly as soon as you reasonably can. This flag will also appear as a banner on your Veridan class dashboard until you mark it handled there.'
  );
  return { subject, body: lines.join('\n') };
}

// Single entry point for every detection path (Tier A, Tier B/clear, the
// standalone-call confirmation or clearance, and the nightly batch field)
// — writes the durable distress_flags record unconditionally, then fires
// the notification email ONLY for a confirmed outcome. A
// 'model_ambiguous_cleared' or empty 'nightly' result still writes a row
// (so trip-rate/false-positive rate are visible later) but never emails
// anyone and never reaches the teacher dashboard banner (see
// getUnresolvedDistressFlags below, which only ever selects confirmed
// rows).
export async function flagDistress(input: FlagDistressInput): Promise<void> {
  const confirmed = CONFIRMED_SOURCES.has(input.source);
  let notified = false;

  if (confirmed) {
    const teacherEmail = await resolveTeacherEmail(input.classId);
    const { subject, body } = buildNotificationEmail(input);
    await sendSupportEmail({ to: teacherEmail ? [teacherEmail] : [], subject, body });
    notified = true;
  }

  try {
    const db = createAdminClient();
    const { error } = await db.from('distress_flags').insert({
      class_id: input.classId,
      owner_code: input.ownerCode,
      session_id: input.sessionId,
      source: input.source,
      confirmed,
      trigger_excerpt: input.triggerExcerpt,
      reasoning: input.reasoning,
      notified,
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    // A logging failure must never be silent for a feature whose entire
    // point is a durable record — this is the one place in this feature
    // where a plain console.error isn't enough to just move on quietly,
    // but it also must not throw back into the student-facing request
    // (the crisis-redirect reply and the email above have already fired
    // regardless of whether this write succeeds).
    console.error('[distress] FAILED TO WRITE distress_flags row — notification may have fired with no durable record', {
      classId: input.classId,
      ownerCode: input.ownerCode,
      source: input.source,
      error: err,
    });
  }
}

// Best-effort display-name resolution for callers that don't already have
// it in hand (the nightly batch, memory.ts — unlike route.ts, which
// already has the student's name from getUserIdentity for scrubbing).
export async function resolveStudentDisplayName(classId: string, ownerCode: string): Promise<string> {
  try {
    const pseudonyms = await listPseudonymsForClass(classId);
    return pseudonyms.find((p) => p.code === ownerCode)?.name ?? ownerCode;
  } catch {
    return ownerCode;
  }
}

export interface DistressFlagRow {
  id: string;
  classId: string;
  ownerCode: string;
  studentName: string;
  source: DistressFlagSource;
  triggerExcerpt: string | null;
  reasoning: string | null;
  createdAt: string;
}

// Teacher dashboard banner's exact data source — genuinely conditional:
// empty whenever there's nothing unresolved, never a static fixture.
// Only ever selects confirmed rows (an ambiguous-but-cleared or empty
// nightly row is never eligible to show here, regardless of `resolved`).
export async function getUnresolvedDistressFlags(classId: string): Promise<DistressFlagRow[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('distress_flags')
    .select('id, class_id, owner_code, source, trigger_excerpt, reasoning, created_at')
    .eq('class_id', classId)
    .eq('confirmed', true)
    .eq('resolved', false)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return [];

  const pseudonyms = await listPseudonymsForClass(classId);
  const nameByCode = new Map(pseudonyms.map((p) => [p.code, p.name]));

  return data.map((row) => ({
    id: row.id as string,
    classId: row.class_id as string,
    ownerCode: row.owner_code as string,
    studentName: nameByCode.get(row.owner_code as string) ?? (row.owner_code as string),
    source: row.source as DistressFlagSource,
    triggerExcerpt: row.trigger_excerpt as string | null,
    reasoning: row.reasoning as string | null,
    createdAt: row.created_at as string,
  }));
}

// Teacher-only "mark as handled" action. Scoped to (id, classId) so one
// teacher can't resolve another class's flag by guessing/observing a uuid
// — same defense-in-depth posture as history.ts's getOwnedSession.
export async function resolveDistressFlag(flagId: string, classId: string, resolvedByUserId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('distress_flags')
    .update({ resolved: true, resolved_at: new Date().toISOString(), resolved_by: resolvedByUserId })
    .eq('id', flagId)
    .eq('class_id', classId)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data !== null;
}
