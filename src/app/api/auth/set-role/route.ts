import { NextResponse } from 'next/server';
import { createClient } from '@/lib/identity/server';
import { createAdminClient } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import { detectAccountType } from '@/lib/auth';
import { matchOrganizationCode } from '@/lib/org/codes';

// Assigns the permission-bearing `type` claim (student/educator), and
// organization_id alongside it when applicable, to the caller's own
// account. Derives the target user from their own session cookie —
// never from client-supplied input — then writes app_metadata with the
// service-role key, since app_metadata cannot be self-edited.
//
// Org-code signups (src/app/api/auth/verify-signup-key/route.ts's new
// path): src/lib/identity/index.ts's signUp() stashes whatever access
// code the user typed into user_metadata.signupCode at account-creation
// time, since this route may not run until much later (first sign-in
// after email confirmation, via ensureRole() — see that file), by which
// point the raw code isn't available anywhere else. That value is
// NEVER trusted directly: it's re-validated here against the real
// organizations table, so tampering with it (user_metadata is
// self-editable) can only ever "succeed" by supplying a real org code —
// the same trust level as already knowing one, not a new escalation.
// A code that matches nothing (including every existing global-key
// signup, whose signupCode is just the global key) falls through to
// today's detectAccountType(email) behavior exactly as before.
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const signupCode =
    typeof user.user_metadata?.signupCode === 'string' ? user.user_metadata.signupCode : '';

  let type = detectAccountType(user.email);
  let organizationId: string | null = null;

  if (signupCode) {
    const db = createDbAdmin();
    const { data: organizations } = await db
      .from('organizations')
      .select('id, teacher_code, student_code');
    const match = organizations ? matchOrganizationCode(signupCode, organizations) : null;
    if (match) {
      type = match.type;
      organizationId = match.organizationId;
    }
  }

  const admin = createAdminClient();
  const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: organizationId ? { type, organization_id: organizationId } : { type },
  });

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({ type, organizationId });
}
