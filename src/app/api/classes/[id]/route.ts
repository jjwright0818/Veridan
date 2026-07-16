import { NextRequest, NextResponse } from 'next/server';
import { createClient as createIdentityClient } from '@/lib/identity/server';
import { findExistingCode, getUserName } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import { toIsoDateOrNull } from '@/lib/date';

async function requireUser() {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user || !user.email) return null;
  return user as typeof user & { email: string };
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

  const { id } = await params;
  const db = createDbAdmin();
  const { data: klass, error } = await db
    .from('classes')
    .select('id, name, subject, code, owner_id, start_date')
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!klass) return NextResponse.json({ error: 'Course not found.' }, { status: 404 });

  const isOwner = klass.owner_id === user.id;
  if (!isOwner) {
    const code = await findExistingCode(user.email, klass.id);
    if (!code) return NextResponse.json({ error: 'Not a member of this course.' }, { status: 403 });
  }

  return NextResponse.json({
    id: klass.id,
    title: klass.name,
    subject: klass.subject,
    code: isOwner ? klass.code : '',
    role: isOwner ? 'teacher' : 'student',
    teacherName: await getUserName(klass.owner_id),
    startDate: klass.start_date,
  });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

  const { id } = await params;
  const db = createDbAdmin();
  const { data: klass, error } = await db
    .from('classes')
    .select('id, owner_id')
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!klass) return NextResponse.json({ error: 'Course not found.' }, { status: 404 });
  if (klass.owner_id !== user.id) {
    return NextResponse.json({ error: 'Only the course owner can change these settings.' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  if (!name || !subject) {
    return NextResponse.json({ error: 'Name and subject are required.' }, { status: 400 });
  }
  // Present-but-invalid is a mistake worth surfacing to the teacher;
  // absent (undefined) just means "leave it unchanged" isn't possible
  // here since this is a full-row update — omitted maps to clearing it.
  if (body.startDate !== undefined && body.startDate !== null && toIsoDateOrNull(body.startDate) === null) {
    return NextResponse.json({ error: 'Start date must be a valid date.' }, { status: 400 });
  }
  const startDate = toIsoDateOrNull(typeof body.startDate === 'string' ? body.startDate : null);

  // Course code is generated once at creation and never editable — see
  // generateCode in src/app/api/classes/route.ts.
  const { data: updated, error: updateError } = await db
    .from('classes')
    .update({ name, subject, start_date: startDate })
    .eq('id', id)
    .select('id, name, subject, code, start_date')
    .single();

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({
    id: updated.id,
    title: updated.name,
    subject: updated.subject,
    code: updated.code,
    role: 'teacher',
    teacherName: (user.user_metadata?.name as string | undefined) || user.email.split('@')[0],
    startDate: updated.start_date,
  });
}
