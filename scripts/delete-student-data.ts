// Admin-only student data-deletion script (no UI, no route — run by hand
// via `npx tsx scripts/delete-student-data.ts ...`). Built because an
// audit found there was NO way to honor a real deletion request at all:
// no route, no button, no script. This is a real classroom pilot with
// real (likely minor) students, so this exists to make deletion
// *possible*, not to be a polished self-serve flow.
//
// Deletes/anonymizes every row this codebase's tables can attribute to
// one student's one enrollment (class_id + owner_code pair — the same
// scoping every other per-student query in this codebase uses, since a
// student's pseudonym is minted fresh per class, see
// src/lib/identity/admin.ts's issuePseudonym). Two projects are touched:
//
//   Identity project (email<->pseudonym mapping):
//     - pseudonyms row for this (email, class_id) — deleted via the
//       EXISTING deletePseudonym(code) helper (src/lib/identity/admin.ts),
//       the same one src/app/api/classes/[id]/roster/[code]/route.ts's
//       DELETE (the "remove from roster" teacher action) already calls.
//       Reused as-is, not reimplemented.
//
//   Main app project (pseudonymous activity data):
//     - enrollments row for (class_id, student_code) — same table/shape
//       the roster DELETE route already clears; duplicated here (not
//       imported from the route) because a route handler isn't
//       importable from a script, but the query is identical.
//     - chat_sessions rows for (class_id, owner_code) — deleting these
//       CASCADES (see supabase/migrations/0005_chat_history.sql,
//       0007_walkthroughs_and_rate_limits.sql, 0011_chat_turn_trace.sql)
//       to also delete every chat_messages, walkthrough_progress, and
//       chat_turn_trace row belonging to those sessions. chat_messages
//       is the actual sensitive payload (real conversation content) —
//       everything else in that cascade is telemetry/progress state tied
//       to the same session.
//     - llm_usage rows referencing those sessions are NOT deleted — their
//       session_id column is `on delete set null`
//       (0009_llm_usage.sql), so the cascade above already strips the
//       link to this student; what remains is bare token-count telemetry
//       with no session/owner/content attribution left at all, which
//       isn't personal data once orphaned this way.
//     - student_memory row for (class_id, owner_code) — the consolidated
//       struggle history, deleted directly (no FK cascade covers this
//       one; it isn't keyed off chat_sessions.id).
//
// Explicitly NOT touched, and why: rate_limit_usage is keyed by
// ip_address (shared by a whole classroom, not attributable to one
// student); walkthrough_generation_usage and memory_batch_jobs are
// class-wide/app-wide counters with no owner_code column at all;
// problem_walkthroughs is shared class-wide cached content (a worked
// solution, not this student's data) keyed on
// (material_id, problem_number, provider_family). Confirmed by grepping
// every migration + src/lib for `owner_code`/`student_code` — see the
// AUDIT this script was written to close.
//
// Safety posture: dry-run by default. Pass --confirm to actually delete.
// Either mode prints exactly what matches before doing anything.
//
// Usage:
//   npx tsx scripts/delete-student-data.ts --class-id <uuid> --owner-code <code> [--confirm]
//   npx tsx scripts/delete-student-data.ts --class-id <uuid> --email <email> [--confirm]

process.loadEnvFile('.env');

import { createAdminClient } from '../src/lib/db/admin';
import { createAdminClient as createIdentityAdmin, deletePseudonym, findExistingCode } from '../src/lib/identity/admin';

interface Args {
  classId: string;
  ownerCode: string | null;
  email: string | null;
  confirm: boolean;
}

function parseArgs(argv: string[]): Args {
  const get = (flag: string): string | null => {
    const i = argv.indexOf(flag);
    return i === -1 ? null : argv[i + 1] ?? null;
  };
  const classId = get('--class-id');
  const ownerCode = get('--owner-code');
  const email = get('--email');
  const confirm = argv.includes('--confirm');

  if (!classId) {
    throw new Error('Missing required --class-id <uuid>.');
  }
  if (!ownerCode && !email) {
    throw new Error('Provide either --owner-code <code> or --email <email>.');
  }
  if (ownerCode && email) {
    throw new Error('Provide only one of --owner-code or --email, not both.');
  }
  return { classId, ownerCode, email, confirm };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const db = createAdminClient();
  const identity = createIdentityAdmin();

  // Resolve email -> owner_code via the identity project first, same
  // lookup src/lib/identity/admin.ts's join flow uses — the main app DB
  // never takes an email directly (invariant 1).
  let ownerCode = args.ownerCode;
  if (!ownerCode) {
    ownerCode = await findExistingCode(args.email!, args.classId);
    if (!ownerCode) {
      console.log(`No pseudonym found for ${args.email} in class ${args.classId}. Nothing to delete.`);
      return;
    }
    console.log(`Resolved ${args.email} -> owner_code ${ownerCode} for class ${args.classId}.`);
  }

  console.log(`\n=== Scanning for class_id=${args.classId} owner_code=${ownerCode} ===\n`);

  const [enrollments, sessions, memory, pseudonyms] = await Promise.all([
    db.from('enrollments').select('id').eq('class_id', args.classId).eq('student_code', ownerCode),
    db.from('chat_sessions').select('id').eq('class_id', args.classId).eq('owner_code', ownerCode),
    db.from('student_memory').select('id').eq('class_id', args.classId).eq('owner_code', ownerCode),
    identity.from('pseudonyms').select('code').eq('class_id', args.classId).eq('code', ownerCode),
  ]);
  for (const [label, res] of [
    ['enrollments', enrollments],
    ['chat_sessions', sessions],
    ['student_memory', memory],
    ['pseudonyms (identity project)', pseudonyms],
  ] as const) {
    if (res.error) throw new Error(`${label}: ${res.error.message}`);
  }

  const sessionIds = (sessions.data ?? []).map((s) => s.id as string);
  let messageCount = 0;
  let progressCount = 0;
  let traceCount = 0;
  if (sessionIds.length > 0) {
    const [messages, progress, trace] = await Promise.all([
      db.from('chat_messages').select('id', { count: 'exact', head: true }).in('session_id', sessionIds),
      db.from('walkthrough_progress').select('id', { count: 'exact', head: true }).in('session_id', sessionIds),
      db.from('chat_turn_trace').select('id', { count: 'exact', head: true }).in('session_id', sessionIds),
    ]);
    if (messages.error) throw new Error(messages.error.message);
    if (progress.error) throw new Error(progress.error.message);
    if (trace.error) throw new Error(trace.error.message);
    messageCount = messages.count ?? 0;
    progressCount = progress.count ?? 0;
    traceCount = trace.count ?? 0;
  }

  console.log(`enrollments row:              ${enrollments.data!.length}`);
  console.log(`chat_sessions rows:           ${sessionIds.length}`);
  console.log(`  -> chat_messages (cascade):        ${messageCount}`);
  console.log(`  -> walkthrough_progress (cascade):  ${progressCount}`);
  console.log(`  -> chat_turn_trace (cascade):        ${traceCount}`);
  console.log(`student_memory row:           ${memory.data!.length}`);
  console.log(`pseudonyms row (identity DB):  ${pseudonyms.data!.length}`);

  const nothingToDo =
    enrollments.data!.length === 0 &&
    sessionIds.length === 0 &&
    memory.data!.length === 0 &&
    pseudonyms.data!.length === 0;
  if (nothingToDo) {
    console.log('\nNo data found for this student in this class. Nothing to delete.');
    return;
  }

  if (!args.confirm) {
    console.log('\nDry run only — no data was deleted. Re-run with --confirm to actually delete the above.');
    return;
  }

  console.log('\n=== Deleting ===\n');

  // chat_sessions first — its ON DELETE CASCADE FKs take chat_messages,
  // walkthrough_progress, and chat_turn_trace with it in the same
  // statement, so those three never need their own explicit delete call.
  if (sessionIds.length > 0) {
    const { error } = await db.from('chat_sessions').delete().in('id', sessionIds);
    if (error) throw new Error(`chat_sessions delete: ${error.message}`);
    console.log(`Deleted ${sessionIds.length} chat_sessions row(s) (cascaded ${messageCount} chat_messages, ${progressCount} walkthrough_progress, ${traceCount} chat_turn_trace).`);
  }

  if (memory.data!.length > 0) {
    const { error } = await db.from('student_memory').delete().eq('class_id', args.classId).eq('owner_code', ownerCode);
    if (error) throw new Error(`student_memory delete: ${error.message}`);
    console.log(`Deleted ${memory.data!.length} student_memory row(s).`);
  }

  if (enrollments.data!.length > 0) {
    const { error } = await db.from('enrollments').delete().eq('class_id', args.classId).eq('student_code', ownerCode);
    if (error) throw new Error(`enrollments delete: ${error.message}`);
    console.log(`Deleted ${enrollments.data!.length} enrollments row(s).`);
  }

  if (pseudonyms.data!.length > 0) {
    // Mirrors src/app/api/classes/[id]/roster/[code]/route.ts's DELETE
    // (the "remove from roster" action) exactly — same helper, not
    // reimplemented.
    await deletePseudonym(ownerCode);
    console.log(`Deleted pseudonyms row for ${ownerCode} (identity project).`);
  }

  console.log('\nDone. This operation is irreversible.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
