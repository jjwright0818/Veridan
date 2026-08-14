import { NextRequest, NextResponse } from 'next/server';
import { createClient as createIdentityClient } from '@/lib/identity/server';
import { findExistingCode, issuePseudonym, getUserName } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';

export async function POST(request: NextRequest) {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user || !user.email) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!code) return NextResponse.json({ error: 'Enter a course code.' }, { status: 400 });

  const db = createDbAdmin();
  const { data: klass, error: lookupError } = await db
    .from('classes')
    .select('id, name, subject, code, owner_id, organization_id')
    .eq('code', code)
    .maybeSingle();

  if (lookupError) return NextResponse.json({ error: lookupError.message }, { status: 500 });
  if (!klass) return NextResponse.json({ error: 'No course found with that code.' }, { status: 404 });

  // Org boundary (supabase/migrations/0017_organizations.sql): a student
  // account that itself has an organization_id can only join classes
  // scoped to that same org. Accounts with no organization_id (every
  // pre-existing account, plus the still-coexisting global-key signup
  // path) skip this check entirely and behave exactly as today.
  const studentOrganizationId = (user.app_metadata?.organization_id as string | undefined) ?? null;
  if (studentOrganizationId && klass.organization_id !== studentOrganizationId) {
    return NextResponse.json(
      { error: 'This course code belongs to a different organization.' },
      { status: 403 }
    );
  }

  const existingCode = await findExistingCode(user.email, klass.id);
  if (!existingCode) {
    const name = (user.user_metadata?.name as string | undefined) || user.email.split('@')[0];
    const studentCode = await issuePseudonym(user.email, klass.id, name);
    const { error: enrollError } = await db
      .from('enrollments')
      .insert({ class_id: klass.id, student_code: studentCode });
    if (enrollError) return NextResponse.json({ error: enrollError.message }, { status: 500 });
  }

  return NextResponse.json({
    id: klass.id,
    title: klass.name,
    subject: klass.subject,
    code: '',
    role: 'student',
    teacherName: await getUserName(klass.owner_id),
  });
}
