import { describe, it, expect } from 'vitest';
import { wrapAsMath, insertFormulaIntoComposer } from './formulaKeyboard';

// Pure handoff logic between the MathLive formula keyboard and the main
// composer textarea — no DOM/React involved, so directly testable.
describe('wrapAsMath', () => {
  it('wraps LaTeX in single dollar delimiters (the tutor model\'s own inline-math convention)', () => {
    expect(wrapAsMath('x^2')).toBe('$x^2$');
  });
});

describe('insertFormulaIntoComposer', () => {
  it('inserts at the tracked selection, replacing it, and reports the new cursor position', () => {
    const result = insertFormulaIntoComposer('solve for x', 6, 9, '\\frac{1}{2}');
    expect(result.value).toBe('solve $\\frac{1}{2}$ x');
    expect(result.cursor).toBe(6 + '$\\frac{1}{2}$'.length);
  });

  it('inserts at a collapsed cursor (selStart === selEnd) without deleting anything', () => {
    const result = insertFormulaIntoComposer('abc', 1, 1, 'x');
    expect(result.value).toBe('a$x$bc');
  });

  it('falls back to appending at the end when there is no tracked selection', () => {
    const result = insertFormulaIntoComposer('what is ', null, null, 'x^2');
    expect(result.value).toBe('what is $x^2$');
    expect(result.cursor).toBe(result.value.length);
  });
});
