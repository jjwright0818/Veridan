// Small, deliberately short blocklist for the name/nickname fields —
// catches obvious joke/offensive entries, not a general profanity
// detector. Exact, normalized match only (not substring), so it doesn't
// false-positive on real names that happen to contain a blocked
// fragment.
const BLOCKED_NAMES = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'piss',
  'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut',
  'admin', 'null', 'undefined', 'test', 'anonymous',
];

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z]/g, '');
}

export function isBlockedName(value: string): boolean {
  const normalized = normalize(value);
  if (!normalized) return false;
  return BLOCKED_NAMES.includes(normalized);
}

// Validates all three fields together — first/last are required for a
// meaningful display name, nickname is optional.
export function validateNameFields(fields: {
  firstName: string;
  lastName: string;
  nickname: string;
}): string | null {
  if (!fields.firstName.trim()) return 'First name is required.';
  if (!fields.lastName.trim()) return 'Last name is required.';
  if (isBlockedName(fields.firstName)) return 'Please enter a real first name.';
  if (isBlockedName(fields.lastName)) return 'Please enter a real last name.';
  if (fields.nickname.trim() && isBlockedName(fields.nickname)) return 'Please enter a real nickname.';
  return null;
}
