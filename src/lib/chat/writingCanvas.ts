// Pure geometry/history logic for the student "write a note" drawing
// canvas (WritingCanvas.tsx): the undo/redo/clear stroke-history
// transitions. Kept dependency-free (no React, no DOM/canvas) so it's
// directly unit-testable without a browser — same convention as
// src/lib/chat/formulaKeyboard.ts.
//
// Points are raw canvas pixels. An earlier version stored them as
// fractions of canvas width/height specifically so a resizable canvas
// could survive being resized without warping — resize was dropped
// entirely (fixed size, per explicit direction after trying v1), so
// that indirection no longer has anything to protect against and was
// removed along with it.
export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  points: Point[];
  color: string;
  lineWidth: number;
}

export interface StrokeHistory {
  strokes: Stroke[];
  redoStack: Stroke[];
}

// Committing a stroke (pointerup/pointercancel) always invalidates any
// pending redo — standard undo semantics, a new action replaces the
// "future" that redo would otherwise restore.
export function commitStroke(history: StrokeHistory, stroke: Stroke): StrokeHistory {
  return { strokes: [...history.strokes, stroke], redoStack: [] };
}

export function undo(history: StrokeHistory): StrokeHistory {
  if (history.strokes.length === 0) return history;
  const last = history.strokes[history.strokes.length - 1];
  return { strokes: history.strokes.slice(0, -1), redoStack: [...history.redoStack, last] };
}

export function redo(history: StrokeHistory): StrokeHistory {
  if (history.redoStack.length === 0) return history;
  const last = history.redoStack[history.redoStack.length - 1];
  return { strokes: [...history.strokes, last], redoStack: history.redoStack.slice(0, -1) };
}

// Clear is deliberately its own independent, non-undoable reset for
// v1 — NOT folded into the undo stack the way committing a stroke is.
export function clearHistory(): StrokeHistory {
  return { strokes: [], redoStack: [] };
}

// Fixed — per explicit direction after trying v1, this size is good
// as-is; no resize handle, no min/max range to clamp into anymore.
export const CANVAS_WIDTH = 800;
export const CANVAS_HEIGHT = 400;

// Brush/stroke width is what's adjustable instead of canvas size — a
// simple slider next to the color wheel (WritingCanvas.tsx), stored per
// stroke (not a single global value) so changing it mid-drawing doesn't
// alter strokes already committed, same rationale color already had.
export const MIN_LINE_WIDTH = 1;
export const MAX_LINE_WIDTH = 12;
export const DEFAULT_LINE_WIDTH = 3;

export const DEFAULT_COLOR = '#111111';

// Stable per-note identifier for Composer.tsx's note-attachment list —
// lets each drawn note be tracked/reopened/removed independently even
// though multiple notes are otherwise structurally identical (same
// file name, same shape). crypto.randomUUID isn't guaranteed in every
// runtime, hence the fallback.
export function createNoteId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
