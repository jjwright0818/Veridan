import { NextRequest, NextResponse } from 'next/server';
import { createClient as createIdentityClient } from '@/lib/identity/server';
import { listPseudonymsForClass, getUserIdentity } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';

// Owner-only. Bridges both projects: the main DB says who's currently
// enrolled (by opaque code), the identity project translates those codes
// back to a name/email for display. Neither project alone has enough to
// render a roster — that's the point of the separation (invariant 1 in
// claude/CLAUDE.md), not an oversight.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const { id } = await params;
  const db = createDbAdmin();
  const { data: klass, error: classError } = await db
    .from('classes')
    .select('id, owner_id, created_at')
    .eq('id', id)
    .maybeSingle();

  if (classError) return NextResponse.json({ error: classError.message }, { status: 500 });
  if (!klass) return NextResponse.json({ error: 'Course not found.' }, { status: 404 });
  if (klass.owner_id !== user.id) {
    return NextResponse.json({ error: 'Only the course owner can view the roster.' }, { status: 403 });
  }

  const { data: enrollments, error: enrollError } = await db
    .from('enrollments')
    .select('student_code, joined_at')
    .eq('class_id', id)
    .order('joined_at', { ascending: true });
  if (enrollError) return NextResponse.json({ error: enrollError.message }, { status: 500 });

  const [identities, owner] = await Promise.all([
    listPseudonymsForClass(id),
    getUserIdentity(klass.owner_id),
  ]);
  const byCode = new Map(identities.map((p) => [p.code, p]));

  const roster = [
    {
      code: '',
      name: owner.name,
      email: owner.email,
      joinedAt: klass.created_at,
      role: 'teacher' as const,
    },
    ...(enrollments ?? []).map((e) => {
      const identity = byCode.get(e.student_code);
      return {
        code: e.student_code,
        name: identity?.name ?? 'Unknown student',
        email: identity?.email ?? '',
        joinedAt: e.joined_at,
        role: 'student' as const,
      };
    }),
  ];

  return NextResponse.json({ roster });
}
