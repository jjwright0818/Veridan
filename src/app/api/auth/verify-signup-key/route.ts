import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import { matchOrganizationCode } from '@/lib/org/codes';

// Gate-only — actual account creation still goes through the normal
// public supabase.auth.signUp() (src/lib/identity/index.ts), which is
// what reliably sends Supabase's own confirmation email via its
// configured templates/SMTP; that's ordinary, well-established GoTrue
// behavior. Recreating that through the admin API (an earlier version
// of this route did) would mean also reimplementing email delivery
// ourselves — not worth it just to add one access-key check in front.
//
// Still closes the "anyone can just sign up" gap for anyone going
// through the app's own UI. It does not stop someone from calling
// Supabase Auth's public signup endpoint directly with the anon key
// (unavoidably public in any Supabase app) — fully closing that also
// requires disabling public self-serve signups in the identity
// project's Auth settings, a manual dashboard change.
function isValidAccessKey(provided: string): boolean {
  const expected = process.env.SIGNUP_ACCESS_KEY;
  if (!expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const accessKey = typeof body.accessKey === 'string' ? body.accessKey : '';

  if (isValidAccessKey(accessKey)) {
    return NextResponse.json({ ok: true });
  }

  // New path, coexisting with the global key above rather than
  // replacing it: an organization's teacher_code or student_code also
  // passes the gate (supabase/migrations/0017_organizations.sql). This
  // route only decides whether signup may proceed — which role/org the
  // account actually gets assigned happens later, in
  // /api/auth/set-role, once the account (and therefore a user id to
  // write app_metadata onto) actually exists. matchOrganizationCode
  // compares against every org's both codes without short-circuiting,
  // so a wrong guess here can't be timed against a near-miss.
  const db = createDbAdmin();
  const { data: organizations, error } = await db
    .from('organizations')
    .select('id, teacher_code, student_code');
  if (!error && organizations && matchOrganizationCode(accessKey, organizations)) {
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Invalid access code.' }, { status: 403 });
}
