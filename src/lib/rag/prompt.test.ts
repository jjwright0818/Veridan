import { describe, it, expect } from 'vitest';
import { repairStrayEscapes, hasDangerousControlChars, stripDangerousControlChars } from './prompt';

// Regression tests for real, observed structured-output corruption (see
// repairStrayEscapes's header comment in prompt.ts): strict-JSON mode
// constrains syntax but not string *contents*, so the model occasionally
// emits an un-doubled backslash before a LaTeX command starting with a
// letter JSON treats as an escape (\frac, \forall, \beta, \nabla, \tan,
// \rho, ...). JSON.parse silently consumes \b/\f as legal escapes,
// corrupting the LaTeX with no thrown exception — invisible until the
// raw stored bytes are inspected.
describe('repairStrayEscapes', () => {
  it('repairs an odd-length backslash run before "frac" (the real observed corruption)', () => {
    const raw = String.raw`{"reply": "$\frac{1}{2}$"}`;
    const repaired = repairStrayEscapes(raw);
    expect(repaired).toBe(String.raw`{"reply": "$\\frac{1}{2}$"}`);
    // Must actually parse to the intended LaTeX, not silently drop the
    // "f" the way an un-repaired \f would.
    const parsed = JSON.parse(repaired);
    expect(parsed.reply).toBe('$\\frac{1}{2}$');
  });

  it('repairs the same shape for other commands starting with b/f (\\beta, \\forall, \\bmod)', () => {
    // Only commands starting with 'b' or 'f' are affected by (and fixed
    // by) this repair — \b and \f are the only two JSON control-char
    // escapes it's safe to mechanically undo (see the header comment).
    // \nabla/\tan/\rho corrupt via \n/\t/\r, a related but DIFFERENT,
    // deliberately-unrepaired failure mode (fixing those would corrupt
    // real newlines/tabs/carriage returns elsewhere in ordinary prose).
    for (const cmd of ['beta', 'forall', 'bmod']) {
      const raw = `{"reply": "$\\${cmd}$"}`;
      const repaired = repairStrayEscapes(raw);
      const parsed = JSON.parse(repaired);
      expect(parsed.reply).toBe(`$\\${cmd}$`);
    }
  });

  it('leaves an already-correct doubled escape untouched', () => {
    const raw = String.raw`{"reply": "$\\frac{1}{2}$"}`;
    expect(repairStrayEscapes(raw)).toBe(raw);
  });

  it('leaves legitimate \\n and \\t escapes untouched, even before a letter', () => {
    // \n and \t are real, common, legal JSON escapes in ordinary prose
    // (e.g. a line break before "Line two") — repairing them would
    // corrupt genuine newlines/tabs, so only \b/\f are ever touched.
    const raw = String.raw`{"reply": "Step 1 done.\nNext step..."}`;
    expect(repairStrayEscapes(raw)).toBe(raw);
    expect(JSON.parse(repairStrayEscapes(raw)).reply).toBe('Step 1 done.\nNext step...');
  });

  it('does not touch \\b/\\f when not followed by a letter', () => {
    const raw = String.raw`{"reply": "a\\b c"}`; // already-doubled, no letter after
    expect(repairStrayEscapes(raw)).toBe(raw);
  });
});

// Post-parse backstop for the same failure class — a real separate
// incident found a literal ESC byte (0x1B) inside an otherwise
// correctly-paired $$...$$ block.
describe('hasDangerousControlChars / stripDangerousControlChars', () => {
  it('flags a literal ESC byte (0x1B), the real observed incident', () => {
    const withEsc = 'x = 5 \x1B more text';
    expect(hasDangerousControlChars(withEsc)).toBe(true);
  });

  it('does not flag ordinary prose with legitimate whitespace control chars', () => {
    const ordinary = 'Step 1: do this.\nStep 2: do that.\tThen finish.\r\n';
    expect(hasDangerousControlChars(ordinary)).toBe(false);
  });

  it('strips dangerous control chars while preserving \\t/\\n/\\r', () => {
    const corrupted = 'a\x1Bb\nc\td\re';
    const cleaned = stripDangerousControlChars(corrupted);
    expect(cleaned).toBe('ab\nc\td\re');
    expect(hasDangerousControlChars(cleaned)).toBe(false);
  });
});
