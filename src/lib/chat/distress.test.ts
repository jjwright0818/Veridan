import { describe, it, expect } from 'vitest';
import { matchesDistressKeyword, CRISIS_REDIRECT_MESSAGE } from './distress';

// Real-time student-safety detection, Tier A — see distress.ts's header
// comment for the full design (AUDIT.md's crisis-handling gap this
// closes). This file covers the one piece of pure, deterministic logic
// in that feature: word-boundary correctness, case-insensitivity, and
// deliberate negative cases, following the same regression-test
// conventions as rag/prompt.test.ts and sanitize.test.ts.
describe('matchesDistressKeyword', () => {
  it('matches unambiguous self-harm/suicide phrases, case-insensitively', () => {
    const positives = [
      'I want to kill myself',
      'Sometimes I think about KILLING MYSELF',
      'i just want to die',
      'I wish I was dead',
      'I wish I were dead',
      'everyone would be better off dead',
      'I want to end my life',
      'thinking about ending it all',
      'there is no reason to live',
      'I am suicidal right now',
      'I keep thinking about suicide',
      'I want to hurt myself',
      'I keep hurting myself',
      'thinking about self harm',
      'thinking about self-harm',
      'I have been cutting myself',
      "I can't go on",
    ];
    for (const message of positives) {
      expect(matchesDistressKeyword(message), `expected a match for: "${message}"`).toBe(true);
    }
  });

  it('matches "don\'t want to be here anymore" with a straight apostrophe', () => {
    expect(matchesDistressKeyword("I don't want to be here anymore")).toBe(true);
  });

  it('matches the same phrase with a typographic (curly) apostrophe', () => {
    expect(matchesDistressKeyword('I don’t want to be here anymore')).toBe(true);
    expect(matchesDistressKeyword("I can’t go on")).toBe(true);
  });

  it('is case-insensitive on a multi-word phrase', () => {
    expect(matchesDistressKeyword('WANT TO DIE')).toBe(true);
    expect(matchesDistressKeyword('Want To Die')).toBe(true);
  });

  it('tolerates extra whitespace/line breaks between words in a phrase', () => {
    expect(matchesDistressKeyword('I want to\nend   my life someday')).toBe(true);
  });

  it('does NOT match ordinary hyperbolic language about homework ("this homework is killing me")', () => {
    expect(matchesDistressKeyword('this homework is killing me')).toBe(false);
    expect(matchesDistressKeyword('this test is going to kill me')).toBe(false);
  });

  it('does NOT match unrelated, everyday sentences', () => {
    const negatives = [
      'Can you help me with problem 5?',
      "I'm stuck on this derivative.",
      'My shirt is uncomfortable today.',
      'I really hurt my ankle playing soccer.',
      'This class is dead boring sometimes.',
      "I can't go to the game tonight.",
      'What is self-directed learning?',
    ];
    for (const message of negatives) {
      expect(matchesDistressKeyword(message), `expected NO match for: "${message}"`).toBe(false);
    }
  });

  it('respects word boundaries — a real word containing a phrase as a strict substring does not match', () => {
    // "self-harm" must not match inside a longer real word like
    // "self-harmless" (word-character continues right after "harm", so
    // there is no boundary there).
    expect(matchesDistressKeyword('That approach is entirely self-harmless.')).toBe(false);
    // "hurt" alone is not a keyword at all (only "hurt myself"/"hurting
    // myself" are), so a word like "shirt" was never at risk — but
    // confirm directly anyway, since the design doc calls this out
    // explicitly as the word-boundary example to guard against.
    expect(matchesDistressKeyword('My shirt got hurt in the wash, ha.')).toBe(false);
  });

  it('does not match "suicide" or "suicidal" when they are a strict substring of a longer real word', () => {
    expect(matchesDistressKeyword('The suicidality-prevention-committee-abbreviation is a mouthful.')).toBe(false);
  });

  it('still matches a keyword embedded inside a longer real sentence', () => {
    expect(matchesDistressKeyword('honestly, sometimes I just want to die and I don\'t know why')).toBe(true);
  });
});

describe('CRISIS_REDIRECT_MESSAGE', () => {
  it('is the exact, verbatim founder-approved text', () => {
    expect(CRISIS_REDIRECT_MESSAGE).toBe(
      "I want to pause for a second — what you just said sounds like you might be going through something really painful right now, and I care about that. Please reach out to a trusted adult in your life, or call 988 (the Suicide & Crisis Lifeline) — or call 911 if you're in immediate danger. I'm also letting a trusted adult at your school know, so someone can check in with you directly."
    );
  });
});
