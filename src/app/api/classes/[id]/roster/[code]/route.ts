import { NextRequest, NextResponse } from 'next/server';
import { createClient as createIdentityClient } from '@/lib/identity/server';
import { deletePseudonym } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';

// Owner-only. Removes both the main DB's enrollment row and the identity
// project's pseudonym for this code — a full removal, not a soft one. If
// the student re-joins later they mint a fresh code (see
// src/lib/identity/admin.ts's deletePseudonym).
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; code: string }> }
) {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const { id, code } = await params;
  const db = createDbAdmin();
  const { data: klass, error: classError } = await db
    .from('classes')
    .select('id, owner_id')
    .eq('id', id)
    .maybeSingle();

  if (classError) return NextResponse.json({ error: classError.message }, { status: 500 });
  if (!klass) return NextResponse.json({ error: 'Course not found.' }, { status: 404 });
  if (klass.owner_id !== user.id) {
    return NextResponse.json({ error: 'Only the course owner can remove a student.' }, { status: 403 });
  }

  const { error: deleteError } = await db
    .from('enrollments')
    .delete()
    .eq('class_id', id)
    .eq('student_code', code);
  if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });

  await deletePseudonym(code);

  return NextResponse.json({ ok: true });
}
