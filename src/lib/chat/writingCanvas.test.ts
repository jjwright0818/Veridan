import { describe, it, expect } from 'vitest';
import { commitStroke, undo, redo, clearHistory } from './writingCanvas';
import type { StrokeHistory, Stroke } from './writingCanvas';

function stroke(color = '#111111'): Stroke {
  return { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], color, lineWidth: 3 };
}

// Pure undo/redo/clear stroke-history transitions for the "write a
// note" drawing canvas — no DOM/canvas involved, so directly testable.
describe('writingCanvas history transitions', () => {
  it('commitStroke appends the stroke and clears any pending redo', () => {
    const s1 = stroke('#111111');
    const s2 = stroke('#ff0000');
    let history: StrokeHistory = clearHistory();
    history = commitStroke(history, s1);
    history = undo(history); // now has a pending redo
    expect(history.redoStack).toHaveLength(1);

    history = commitStroke(history, s2);
    expect(history.strokes).toEqual([s2]);
    expect(history.redoStack).toEqual([]); // new action invalidates the old redo
  });

  it('undo moves the last stroke to the redo stack', () => {
    const s1 = stroke();
    const history = commitStroke(clearHistory(), s1);
    const undone = undo(history);
    expect(undone.strokes).toEqual([]);
    expect(undone.redoStack).toEqual([s1]);
  });

  it('undo on an empty history is a no-op', () => {
    const empty = clearHistory();
    expect(undo(empty)).toEqual(empty);
  });

  it('redo restores the most recently undone stroke', () => {
    const s1 = stroke();
    let history = commitStroke(clearHistory(), s1);
    history = undo(history);
    history = redo(history);
    expect(history.strokes).toEqual([s1]);
    expect(history.redoStack).toEqual([]);
  });

  it('redo on an empty redo stack is a no-op', () => {
    const history = commitStroke(clearHistory(), stroke());
    expect(redo(history)).toEqual(history);
  });

  it('clearHistory always returns an empty, independent history', () => {
    expect(clearHistory()).toEqual({ strokes: [], redoStack: [] });
  });

  it('undo/redo round-trips back to the original state', () => {
    const s1 = stroke('#111111');
    const s2 = stroke('#ff0000');
    let history = commitStroke(clearHistory(), s1);
    history = commitStroke(history, s2);
    const afterBoth = history;
    history = undo(history);
    history = redo(history);
    expect(history).toEqual(afterBoth);
  });
});
