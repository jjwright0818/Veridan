import { describe, it, expect } from 'vitest';
import { generateOrganizationCode, matchOrganizationCode } from './codes';
import type { OrganizationCodeRow } from './codes';

const orgs: OrganizationCodeRow[] = [
  { id: 'org-1', teacher_code: 'TCH-ACME-K7N2XQ8H4D', student_code: 'STU-ACME-P3M9WZ2A6J' },
  { id: 'org-2', teacher_code: 'TCH-WEST-7F4G2H8K3M', student_code: 'STU-WEST-9D5R1T6Y0B' },
];

// Regression coverage for the role/org-determination logic that
// backstops the new organization-code signup path (see
// src/app/api/auth/set-role/route.ts and verify-signup-key/route.ts):
// which code was presented must map to exactly the right role and
// organization, must not match across organizations, and must fall
// through cleanly (no match) for anything that isn't a real org code —
// which is what lets the pre-existing global SIGNUP_ACCESS_KEY path
// keep working untouched.
describe('matchOrganizationCode', () => {
  it('matches a teacher_code to the educator role and its own org', () => {
    expect(matchOrganizationCode('TCH-ACME-K7N2XQ8H4D', orgs)).toEqual({
      organizationId: 'org-1',
      type: 'educator',
    });
  });

  it('matches a student_code to the student role and its own org', () => {
    expect(matchOrganizationCode('STU-WEST-9D5R1T6Y0B', orgs)).toEqual({
      organizationId: 'org-2',
      type: 'student',
    });
  });

  it('is case-insensitive and trims whitespace, like the join-code UX', () => {
    expect(matchOrganizationCode('  tch-acme-k7n2xq8h4d  ', orgs)).toEqual({
      organizationId: 'org-1',
      type: 'educator',
    });
  });

  it('does not match a code across organizations', () => {
    // A student_code from org-2 must not resolve against org-1 or as a
    // teacher_code anywhere.
    const match = matchOrganizationCode('STU-WEST-9D5R1T6Y0B', orgs);
    expect(match?.organizationId).not.toBe('org-1');
  });

  it('returns null for a value that matches no organization (e.g. the global SIGNUP_ACCESS_KEY)', () => {
    expect(matchOrganizationCode('some-unrelated-global-key', orgs)).toBeNull();
  });

  it('returns null for an empty string', () => {
    expect(matchOrganizationCode('', orgs)).toBeNull();
  });

  it('returns null against an empty organizations list', () => {
    expect(matchOrganizationCode('TCH-ACME-K7N2XQ8H4D', [])).toBeNull();
  });

  it('does not false-positive on a code that is a substring/prefix of a real code', () => {
    expect(matchOrganizationCode('TCH-ACME-K7N2XQ8H4', orgs)).toBeNull();
    expect(matchOrganizationCode('TCH-ACME', orgs)).toBeNull();
  });
});

describe('generateOrganizationCode', () => {
  it('produces a teacher code tagged TCH- and a student code tagged STU-', () => {
    expect(generateOrganizationCode('teacher', 'Acme District')).toMatch(/^TCH-/);
    expect(generateOrganizationCode('student', 'Acme District')).toMatch(/^STU-/);
  });

  it('uses only uppercase alphanumerics, distinct in shape from the class-join-code format', () => {
    // Class join codes (src/app/api/classes/route.ts's generateCode) are
    // `SUBJ-1234` — 4 letters + a dash + 4 digits. Org codes must not be
    // mistakable for one.
    const code = generateOrganizationCode('teacher', 'Acme District');
    expect(code).toMatch(/^[A-Z0-9-]+$/);
    expect(code.length).toBeGreaterThan(15);
  });

  it('never includes visually ambiguous characters I, L, O, U', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateOrganizationCode('student', 'Acme');
      const suffix = code.split('-')[2];
      expect(suffix).toBeDefined();
      expect(suffix).not.toMatch(/[ILOU]/);
    }
  });

  it('falls back to ORG when the org name has no alphanumeric characters', () => {
    expect(generateOrganizationCode('teacher', '!!!')).toMatch(/^TCH-ORG-/);
  });

  it('generates different codes on repeated calls (random suffix)', () => {
    const codes = new Set(Array.from({ length: 20 }, () => generateOrganizationCode('teacher', 'Acme')));
    expect(codes.size).toBe(20);
  });
});
