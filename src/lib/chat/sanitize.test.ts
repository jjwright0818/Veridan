import { describe, it, expect } from 'vitest';
import { stripLoneSurrogates } from './sanitize';

// Regression test for a real production bug: a lone (unpaired) UTF-16
// surrogate half in model-generated text crashes Postgres/PostgREST on
// insert ("unsupported Unicode escape sequence") — see sanitize.ts's
// header comment and history.ts's appendMessage / walkthrough.ts's
// appendCommonQuestion, the two write paths this actually guards.
describe('stripLoneSurrogates', () => {
  it('leaves ordinary text untouched', () => {
    expect(stripLoneSurrogates('The derivative of x^2 is 2x.')).toBe('The derivative of x^2 is 2x.');
  });

  it('leaves real surrogate pairs (emoji) byte-identical', () => {
    const withEmoji = 'Great job! \u{1F389} Keep going.';
    expect(stripLoneSurrogates(withEmoji)).toBe(withEmoji);
  });

  it('leaves Unicode Mathematical Alphanumeric Symbols (real multi-byte content) intact', () => {
    // 𝑥 (U+1D465, MATHEMATICAL ITALIC SMALL X) is a real surrogate pair,
    // not a lone half — must survive unchanged.
    const mathItalicX = '\u{1D465} + 1 = 0';
    expect(stripLoneSurrogates(mathItalicX)).toBe(mathItalicX);
  });

  it('replaces a lone high surrogate not followed by a low surrogate', () => {
    const broken = 'before\uD800after';
    const result = stripLoneSurrogates(broken);
    expect(result).not.toBe(broken);
    expect(result).toBe('before�after');
  });

  it('replaces a lone low surrogate not preceded by a high surrogate', () => {
    const broken = 'before\uDC00after';
    const result = stripLoneSurrogates(broken);
    expect(result).not.toBe(broken);
    expect(result).toBe('before�after');
  });

  it('produces well-formed output safe for JSON/Postgres round-tripping', () => {
    const broken = 'x = 5\uD800, y = 10';
    const cleaned = stripLoneSurrogates(broken);
    // The real-world failure mode: JSON.stringify + Postgres jsonb both
    // reject a lone surrogate. A cleaned string must round-trip safely.
    expect(() => JSON.parse(JSON.stringify(cleaned))).not.toThrow();
  });
});
