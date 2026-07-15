import { randomBytes } from 'crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

// Service-role access to the identity project. Server-only — never import
// this from a client component. Confined to writing permission-bearing
// fields (app_metadata) that users must not be able to self-edit, and to
// the email<->pseudonym mapping (invariant 1 in claude/CLAUDE.md).
export function createAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_IDENTITY_SUPABASE_URL!,
    process.env.IDENTITY_SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

// Mints a fresh opaque pseudonym for one enrollment and writes the
// email<->code mapping. Never reused across a student's other
// enrollments, so activity in different classes can't be correlated
// via a shared code. `name` is stored here too (identity-project only)
// so the teacher's roster view doesn't need a second admin lookup.
export async function issuePseudonym(email: string, classId: string, name: string): Promise<string> {
  const code = `stu_${randomBytes(9).toString('hex')}`;
  const admin = createAdminClient();
  const { error } = await admin.from('pseudonyms').insert({ code, email, class_id: classId, name });
  if (error) throw new Error(error.message);
  return code;
}

// name + email for every pseudonym issued for a given class — used only
// by the owning teacher's roster view (GET /api/classes/[id]/roster),
// never by the main app DB, RAG pipeline, or any LLM adapter.
export async function listPseudonymsForClass(
  classId: string
): Promise<{ code: string; email: string; name: string }[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('pseudonyms')
    .select('code, email, name')
    .eq('class_id', classId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    code: row.code as string,
    email: row.email as string,
    name: (row.name as string | null) || (row.email as string).split('@')[0],
  }));
}

// All class ids a given email already has a pseudonym for.
export async function findClassIdsForEmail(email: string): Promise<string[]> {
  const admin = createAdminClient();
  const { data, error } = await admin.from('pseudonyms').select('class_id').eq('email', email);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.class_id as string);
}

// An existing pseudonym for this email/class pair, if the student has
// already enrolled once before — avoids minting a new code on repeat joins.
export async function findExistingCode(email: string, classId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('pseudonyms')
    .select('code')
    .eq('email', email)
    .eq('class_id', classId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.code ?? null;
}

export interface UserIdentity {
  name: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
}

// Name + email for a user (teacher or student — both authenticate
// against this identity project regardless of role; pseudonymization is
// about how the *main* project references a student, not about their
// identity-project account, so this lookup works for either) looked up
// by identity-project user id. firstName/lastName/nickname feed the
// chat's name-scrubbing chokepoint (src/lib/scrub/names.ts) — never
// used by the main app DB or RAG pipeline directly.
export async function getUserIdentity(userId: string): Promise<UserIdentity> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user) return { name: 'Unknown', email: '', firstName: null, lastName: null, nickname: null };
  const email = data.user.email ?? '';
  const firstName = (data.user.user_metadata?.firstName as string | undefined) || null;
  const lastName = (data.user.user_metadata?.lastName as string | undefined) || null;
  const nickname = (data.user.user_metadata?.nickname as string | undefined) || null;
  const name =
    firstName || lastName
      ? [firstName, lastName].filter(Boolean).join(' ')
      : (data.user.user_metadata?.name as string | undefined) || email.split('@')[0] || 'Unknown';
  return { name, email, firstName, lastName, nickname };
}

export async function getUserName(userId: string): Promise<string> {
  return (await getUserIdentity(userId)).name;
}

// Removes one student's pseudonym entirely — used when a teacher removes
// a student from their roster. Deliberately deletes rather than leaves an
// orphaned mapping around: if the student re-enrolls later, they mint a
// fresh code (findExistingCode won't find this one anymore), which is
// consistent with "fresh code per enrollment," not a special case.
export async function deletePseudonym(code: string): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.from('pseudonyms').delete().eq('code', code);
  if (error) throw new Error(error.message);
}
