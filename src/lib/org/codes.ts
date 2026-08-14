import { randomBytes, timingSafeEqual, createHash } from 'crypto';

// Real multi-tenant "organization" concept: each org has two distinct
// codes (see supabase/migrations/0017_organizations.sql), one per role.
// Presenting a code at signup determines role (and org membership)
// directly — no email-domain guessing involved (contrast with
// src/lib/auth.ts's detectAccountType, which stays exactly as-is as the
// fallback for the pre-existing global SIGNUP_ACCESS_KEY signup path).
// Provisioned only via scripts/create-organization.ts.

export type OrganizationRole = 'educator' | 'student';

export interface OrganizationCodeRow {
  id: string;
  teacher_code: string;
  student_code: string;
}

export interface OrganizationCodeMatch {
  organizationId: string;
  type: OrganizationRole;
}

// Crockford-ish base32 alphabet, uppercase only, with visually ambiguous
// characters (I, L, O, U) dropped — codes are meant to be read aloud /
// retyped by a human, not just copy-pasted. 32 symbols means
// `byte % 32` has zero modulo bias.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function randomCodeSuffix(length: number): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

// Distinct in shape from both the global SIGNUP_ACCESS_KEY (an opaque
// env-var secret) and the class-join-code format (src/app/api/classes/
// route.ts's generateCode: `SUBJ-1234`, a 4-letter prefix + 4 digits) —
// a `TCH-`/`STU-` role tag plus a 10-char random suffix reads
// unmistakably as a different kind of code, so nobody confuses which
// system a given code belongs to.
export function generateOrganizationCode(role: 'teacher' | 'student', orgName: string): string {
  const tag = role === 'teacher' ? 'TCH' : 'STU';
  const namePart = (orgName.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || 'ORG').toUpperCase();
  return `${tag}-${namePart}-${randomCodeSuffix(10)}`;
}

// Fixed-length digest comparison: hashing both sides to a 32-byte
// SHA-256 output first means timingSafeEqual never needs a length-
// mismatch branch. That matters more here than in the single-secret
// global-key check (verify-signup-key's isValidAccessKey): this
// function runs once per candidate code across every organization, so a
// naive length-check-then-timingSafeEqual per row would let an attacker
// use response timing to learn which candidate's length matched the
// input before any content was compared at all.
function constantTimeEquals(a: string, b: string): boolean {
  const ah = createHash('sha256').update(a, 'utf8').digest();
  const bh = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ah, bh);
}

// Checks `provided` against EVERY organization's both codes, never
// short-circuiting on the first match, so total work — and therefore
// response timing — is the same whether there's no match, one match,
// or (impossible by the unique constraint, but not assumed here) more
// than one. Case/whitespace-normalized since codes are meant to be
// typed by a human (mirrors the join-code UX in
// src/app/api/classes/join/route.ts).
export function matchOrganizationCode(
  provided: string,
  organizations: OrganizationCodeRow[]
): OrganizationCodeMatch | null {
  const normalized = provided.trim().toUpperCase();
  let match: OrganizationCodeMatch | null = null;
  for (const org of organizations) {
    if (constantTimeEquals(normalized, org.teacher_code)) {
      match = { organizationId: org.id, type: 'educator' };
    }
    if (constantTimeEquals(normalized, org.student_code)) {
      match = { organizationId: org.id, type: 'student' };
    }
  }
  return match;
}
