export type AccountType = 'student' | 'educator';

export interface AuthUser {
  name: string;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
  email: string;
  type: AccountType;
}

// Domains registered as institutional partners.
// In production this would be a database lookup.
//
// Sourced from STUDENT_EMAIL_DOMAINS (comma-separated) so a new pilot's
// domains are a config change, not a code change + redeploy. Falls back to
// this hardcoded default when the env var is unset, so deployments that
// haven't set it keep today's behavior.
const DEFAULT_PARTNER_DOMAINS: string[] = [
  'student.edu',
  // add real partner domains here, e.g. 'students.university.edu'
];

function parsePartnerDomains(raw: string | undefined): string[] {
  if (!raw) return DEFAULT_PARTNER_DOMAINS;
  const domains = raw
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  return domains.length > 0 ? domains : DEFAULT_PARTNER_DOMAINS;
}

const PARTNER_DOMAINS: string[] = parsePartnerDomains(
  process.env.STUDENT_EMAIL_DOMAINS
);

export function detectAccountType(email: string): AccountType {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  const isPartner = PARTNER_DOMAINS.some(
    (d) => domain === d || domain.endsWith(`.${d}`)
  );
  return isPartner ? 'student' : 'educator';
}
