import { NextRequest, NextResponse } from 'next/server';
import { createClient as createIdentityClient } from '@/lib/identity/server';
import { findClassIdsForEmail, getUserName } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';

async function requireUser() {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user || !user.email) return null;
  return user as typeof user & { email: string };
}

// Numeric substrings avoided in generated codes — standard practice for
// auto-generated codes shown publicly (gift cards, coupons, phone
// numbers): denylist a few patterns and regenerate on match, rather than
// risk an unprofessional-looking code for a K-12 product.
const BAD_NUMBER_PATTERNS = ['69', '666', '420'];

function generateCode(subject: string): string {
  const prefix = (subject.split(/\s+/)[0] || 'CLASS').slice(0, 4).toUpperCase();
  let suffix: string;
  do {
    suffix = String(Math.floor(1000 + Math.random() * 9000));
  } while (BAD_NUMBER_PATTERNS.some((p) => suffix.includes(p)));
  return `${prefix}-${suffix}`;
}

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

  const db = createDbAdmin();

  const [{ data: owned, error: ownedError }, studentClassIds] = await Promise.all([
    db.from('classes').select('id, name, subject, code, owner_id, start_date').eq('owner_id', user.id),
    findClassIdsForEmail(user.email),
  ]);
  if (ownedError) return NextResponse.json({ error: ownedError.message }, { status: 500 });

  const ownedIds = new Set((owned ?? []).map((c) => c.id));
  const enrolledIds = studentClassIds.filter((id) => !ownedIds.has(id));

  let enrolled: { id: string; name: string; subject: string; code: string; owner_id: string; start_date: string | null }[] = [];
  if (enrolledIds.length > 0) {
    const { data, error } = await db
      .from('classes')
      .select('id, name, subject, code, owner_id, start_date')
      .in('id', enrolledIds);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    enrolled = data ?? [];
  }

  const all = [
    ...(owned ?? []).map((c) => ({ ...c, role: 'teacher' as const })),
    ...enrolled.map((c) => ({ ...c, role: 'student' as const })),
  ];

  const classes = await Promise.all(
    all.map(async (c) => ({
      id: c.id,
      title: c.name,
      subject: c.subject,
      code: c.role === 'teacher' ? c.code : '',
      role: c.role,
      teacherName: await getUserName(c.owner_id),
      startDate: c.start_date,
    }))
  );

  return NextResponse.json({ classes });
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (user.app_metadata?.type !== 'educator') {
    return NextResponse.json({ error: 'Only educator accounts can create a course.' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  if (!name || !subject) {
    return NextResponse.json({ error: 'Course name and subject are required.' }, { status: 400 });
  }

  const db = createDbAdmin();

  // Scopes the new class to the creating teacher's own org, if they have
  // one (supabase/migrations/0017_organizations.sql) — never accepted
  // from the request body, only ever the creator's own app_metadata, so
  // there's no client-supplied value to validate against anything. An
  // account with no organization_id (every pre-existing account, plus
  // the still-coexisting global-key signup path) stamps null here,
  // exactly today's behavior.
  const organizationId = (user.app_metadata?.organization_id as string | undefined) ?? null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode(subject);
    const { data, error } = await db
      .from('classes')
      .insert({ name, subject, code, owner_id: user.id, organization_id: organizationId })
      .select('id, name, subject, code')
      .single();

    if (!error && data) {
      return NextResponse.json({
        id: data.id,
        title: data.name,
        subject: data.subject,
        code: data.code,
        role: 'teacher',
        teacherName: (user.user_metadata?.name as string | undefined) || user.email.split('@')[0],
      });
    }
    if (error && error.code !== '23505') {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    // 23505 = unique_violation on code — regenerate and retry.
  }

  return NextResponse.json({ error: 'Could not generate a unique course code. Try again.' }, { status: 500 });
}
