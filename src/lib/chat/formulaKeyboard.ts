// Handoff logic for the student formula keyboard: wraps a finished
// LaTeX formula (built by FormulaKeyboard.tsx, backed by MathLive's own
// <math-field> — it owns cursor/selection/backspace internally, so
// there's no more manual string-splicing for that part) and splices it
// into the main composer's plain-text value. Kept dependency-free (no
// React, no DOM) so it's directly unit-testable without a browser.

export interface CursorSplice {
  value: string;
  cursor: number;
}

// Replaces [start, end) in `text` with `insertion` and reports where
// the cursor should land afterward (at the end of the inserted text).
function splice(text: string, start: number, end: number, insertion: string): CursorSplice {
  const value = text.slice(0, start) + insertion + text.slice(end);
  const cursor = start + insertion.length;
  return { value, cursor };
}

// The exact delimiter convention the tutor model itself already uses
// (see ChatMarkdown.tsx's remark-math setup) — wrapping in single
// dollars is what makes the exported string render as real typeset
// math once it lands in a sent chat message, with no backend changes.
export function wrapAsMath(latex: string): string {
  return `$${latex}$`;
}

// Splices the wrapped formula into the main composer's plain-text
// value at its current cursor position. Falls back to appending at
// the end when there's no tracked selection (e.g. the textarea was
// never focused this session).
export function insertFormulaIntoComposer(
  current: string,
  selStart: number | null,
  selEnd: number | null,
  latex: string
): CursorSplice {
  const wrapped = wrapAsMath(latex);
  const start = selStart ?? current.length;
  const end = selEnd ?? current.length;
  return splice(current, start, end, wrapped);
}
