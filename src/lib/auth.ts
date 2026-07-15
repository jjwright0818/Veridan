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
const PARTNER_DOMAINS: string[] = [
  'student.edu',
  // add real partner domains here, e.g. 'students.university.edu'
];

export function detectAccountType(email: string): AccountType {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  const isPartner = PARTNER_DOMAINS.some(
    (d) => domain === d || domain.endsWith(`.${d}`)
  );
  return isPartner ? 'student' : 'educator';
}
