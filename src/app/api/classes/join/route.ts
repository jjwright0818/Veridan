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
    .select('id, name, subject, code, owner_id')
    .eq('code', code)
    .maybeSingle();

  if (lookupError) return NextResponse.json({ error: lookupError.message }, { status: 500 });
  if (!klass) return NextResponse.json({ error: 'No course found with that code.' }, { status: 404 });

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
