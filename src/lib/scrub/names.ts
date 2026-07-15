// PII scrubbing chokepoint for the chat (CLAUDE.md invariant 3 — "only
// the opaque pseudonymous code leaves for a model API... scrub payload
// content, not just auth tokens"). Reversible placeholder substitution,
// not encryption: nothing here asks the model to decrypt anything, so
// the placeholder only needs to be a token the model can echo back
// verbatim, not something cryptographically meaningful to it — a plain,
// consistent tag is far more reliable for that than a block of
// ciphertext, which a model is much more likely to garble in transit.
export interface NameFields {
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
}

const PLACEHOLDER = {
  firstName: '⟦STUDENT_FIRST_NAME⟧',
  lastName: '⟦STUDENT_LAST_NAME⟧',
  nickname: '⟦STUDENT_NICKNAME⟧',
} as const;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceWholeWord(text: string, needle: string, replacement: string): string {
  if (!needle.trim()) return text;
  return text.replace(new RegExp(`\\b${escapeRegExp(needle.trim())}\\b`, 'gi'), replacement);
}

// Runs on the student's own message before it reaches the model.
export function scrubNames(text: string, names: NameFields): string {
  let result = text;
  if (names.firstName) result = replaceWholeWord(result, names.firstName, PLACEHOLDER.firstName);
  if (names.lastName) result = replaceWholeWord(result, names.lastName, PLACEHOLDER.lastName);
  if (names.nickname) result = replaceWholeWord(result, names.nickname, PLACEHOLDER.nickname);
  return result;
}

// Reverses it on the model's response before showing the student
// anything — plain string replacement, not a regex, since we're matching
// our own exact placeholder tokens, not user-supplied text.
export function unscrubNames(text: string, names: NameFields): string {
  let result = text;
  if (names.firstName) result = result.split(PLACEHOLDER.firstName).join(names.firstName);
  if (names.lastName) result = result.split(PLACEHOLDER.lastName).join(names.lastName);
  if (names.nickname) result = result.split(PLACEHOLDER.nickname).join(names.nickname);
  return result;
}

// Appended to the chat system prompt. Framed as "this is the student's
// name" first and "reproduce it exactly" second — the model should use
// it the way it would use any name (naturally, only where a name fits,
// never forced into a response that doesn't call for one), not treat
// the instruction as "your job is to echo this token." Exact-character
// reproduction is still required whenever the model does use one, since
// unscrubNames does a literal string match, but that's a mechanical
// constraint layered on top of normal name usage, not the point of it.
export function buildScrubInstructions(): string {
  return `The student's real name has been withheld from you completely —
nothing you receive contains it. Wherever they typed their name, you'll
see one of these placeholder tokens instead: ⟦STUDENT_FIRST_NAME⟧,
⟦STUDENT_LAST_NAME⟧, ⟦STUDENT_NICKNAME⟧.

Treat whichever token appears as the student's actual name, and use it
the same way you'd use anyone's name: naturally, and only where
addressing them by name actually fits (e.g. a greeting). Plenty of good
responses won't need a name at all — don't force one in just because a
token is available. When you do use a token, reproduce it exactly as
written, character for character, so it can be matched back to their
real name afterward. Never mention the token itself, that a name was
withheld, or that any substitution is happening.`;
}
