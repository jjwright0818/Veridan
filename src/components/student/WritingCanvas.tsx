'use client';

import { useEffect, useRef, useState } from 'react';
import { X, Undo2, Redo2, Trash2, Check } from 'lucide-react';
import ColorWheel from './ColorWheel';
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  DEFAULT_COLOR,
  MIN_LINE_WIDTH,
  MAX_LINE_WIDTH,
  DEFAULT_LINE_WIDTH,
  clearHistory,
  commitStroke,
  undo as undoHistory,
  redo as redoHistory,
  type Stroke,
  type StrokeHistory,
  type Point,
} from '@/lib/chat/writingCanvas';

// A "write a note" drawing canvas that floats above the composer, same
// popover-panel convention as MaterialPanel/FormulaKeyboard in
// Composer.tsx. Plain HTML <canvas> + Pointer Events — pointerdown/
// pointermove/pointerup/pointercancel unify mouse and touch with one
// code path, no drawing library needed.
//
// Self-contained in its own file (not inlined into Composer.tsx) given
// the state complexity: stroke history and live drawing need to
// interact correctly. On close, the caller unmounts this component
// entirely (conditional render, not hide-via-CSS) — that's what
// guarantees no stale strokes/undo-state carry over next time it's
// reopened, for free, via normal React unmount semantics — EXCEPT when
// reopening specifically to edit an existing note (initialHistory),
// where carrying state forward is the whole point.

interface WritingCanvasProps {
  // onSubmit gets both the exported PNG (what actually gets attached and
  // sent) and the underlying stroke history (what Composer holds onto so
  // clicking the resulting attachment can reopen this panel pre-loaded
  // for further editing — a PNG alone can't be edited back into vector
  // strokes, so the source data has to travel alongside it).
  onSubmit: (file: File, history: StrokeHistory) => void;
  onClose: () => void;
  initialHistory?: StrokeHistory;
}

// The single source of truth for on-screen content — clears the canvas
// and replays every committed stroke, in order. Called after every
// history change (draw/undo/redo/clear).
function redrawAll(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.lineWidth = stroke.lineWidth;
    if (stroke.points.length === 1) {
      // A tap with no drag — draw a dot so it's not silently invisible.
      const p = stroke.points[0];
      ctx.beginPath();
      ctx.fillStyle = stroke.color;
      ctx.arc(p.x, p.y, stroke.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.strokeStyle = stroke.color;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
  }
}

export default function WritingCanvas({ onSubmit, onClose, initialHistory }: WritingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [history, setHistory] = useState<StrokeHistory>(() => initialHistory ?? clearHistory());
  const [activeColor, setActiveColor] = useState<string>(DEFAULT_COLOR);
  const [activeLineWidth, setActiveLineWidth] = useState<number>(DEFAULT_LINE_WIDTH);
  const [wheelOpen, setWheelOpen] = useState(false);
  const swatchRef = useRef<HTMLButtonElement>(null);
  const wheelPopoverRef = useRef<HTMLDivElement>(null);
  // The whole floating panel (header + color/brush row + canvas +
  // footer) — used below to detect a genuine outside click. The color
  // wheel popover and brush-width slider are both DOM descendants of
  // this same container (no portal involved anywhere in this tree), so
  // a plain contains() check already treats clicks on them as
  // "inside" for free, with no separate carve-out needed.
  const panelRef = useRef<HTMLDivElement>(null);

  // In-progress stroke while a pointer is down — a plain ref, not
  // state: every pointermove would otherwise trigger a React re-render
  // for a value nothing in the render output needs (the live segment is
  // drawn directly onto the canvas, imperatively, in handlePointerMove).
  const currentStrokeRef = useRef<Stroke | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    redrawAll(canvas, history.strokes);
  }, [history.strokes]);

  // Close the wheel popover on an outside click — same pattern used
  // throughout this app's other popovers (Composer.tsx's menus, Sidebar's
  // profile menu).
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (swatchRef.current?.contains(target)) return;
      if (wheelPopoverRef.current?.contains(target)) return;
      setWheelOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // Close the whole canvas on a genuine outside click (e.g. back onto
  // the composer's textarea, or anywhere else on the page) — same
  // non-destructive semantics as the Cancel button (below): whatever
  // was drawn since the last Done is discarded, nothing is submitted.
  // Runs as its own effect (rather than folded into the wheel-popover
  // one above) since it targets a different element (the whole panel,
  // not just the swatch/popover) and has a different lifetime concern
  // — this one calls back out to the parent via onClose.
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [onClose]);

  function getPoint(e: React.PointerEvent, canvas: HTMLCanvasElement): Point {
    const rect = canvas.getBoundingClientRect();
    // The canvas's CSS display size (rect.width/height) and its backing
    // pixel size (canvas.width/height) can still diverge under
    // responsive layout (e.g. a narrow mobile viewport) even with a
    // fixed backing resolution — this scale factor keeps drawing
    // aligned with the pointer regardless of that difference.
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Keeps receiving move events even if the drag leaves the canvas's
    // bounds — without this, a fast stroke that momentarily crosses the
    // edge would drop points and leave a visible gap.
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    currentStrokeRef.current = { points: [getPoint(e, canvas)], color: activeColor, lineWidth: activeLineWidth };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const stroke = currentStrokeRef.current;
    if (!canvas || !stroke) return;
    const prev = stroke.points[stroke.points.length - 1];
    const next = getPoint(e, canvas);
    stroke.points.push(next);

    // Live feedback — draw just the new segment rather than a full
    // redrawAll on every move.
    const ctx = canvas.getContext('2d');
    if (ctx && prev) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = stroke.lineWidth;
      ctx.strokeStyle = stroke.color;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(next.x, next.y);
      ctx.stroke();
    }
  }

  // pointerup and pointercancel are treated identically — a stroke-end
  // either way — so a browser gesture interruption (e.g. an OS-level
  // gesture stealing the pointer mid-drag) can never leave a stroke
  // stuck "open" and undrawable/undoable.
  function endStroke() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const stroke = currentStrokeRef.current;
    currentStrokeRef.current = null;
    if (!stroke) return;
    setHistory((h) => commitStroke(h, stroke));
  }

  function handleUndo() {
    setHistory((h) => undoHistory(h));
  }
  function handleRedo() {
    setHistory((h) => redoHistory(h));
  }
  function handleClear() {
    setHistory(clearHistory());
  }

  function handleDone() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // PNG, not JPEG — mostly-flat-background line art compresses
    // losslessly and stays nowhere near the composer's attachment size
    // cap at this resolution, with no blocky artifacts on thin strokes.
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], 'handwritten-note.png', { type: 'image/png' });
      onSubmit(file, history);
    }, 'image/png');
  }

  const canUndo = history.strokes.length > 0;
  const canRedo = history.redoStack.length > 0;
  const canSubmit = history.strokes.length > 0;

  return (
    <div
      ref={panelRef}
      style={{
        position: 'absolute',
        bottom: 'calc(100% + 8px)',
        left: 0,
        right: 0,
        background: '#fff',
        border: '1px solid rgba(0,0,0,0.1)',
        borderRadius: 14,
        boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
        zIndex: 400,
        overflow: 'hidden',
      }}
    >
      {/* Header — mirrors MaterialPanel/FormulaKeyboard's sticky header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '12px 14px',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          gap: 10,
        }}
      >
        <span style={{ flex: 1, fontSize: 14.5, fontWeight: 600, color: '#111' }}>Write a note</span>
        <button
          onClick={onClose}
          style={{ display: 'flex', color: '#bbb', background: 'none', border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0 }}
        >
          <X size={16} />
        </button>
      </div>

      {/* Color wheel + brush width + history controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', position: 'relative' }}>
        <button
          type="button"
          ref={swatchRef}
          onClick={() => setWheelOpen((o) => !o)}
          aria-label="Color"
          title="Color"
          style={{
            width: 28,
            height: 28,
            padding: 0,
            background: activeColor,
            border: '1px solid rgba(0,0,0,0.15)',
            borderRadius: '50%',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        />
        {wheelOpen && (
          <div
            ref={wheelPopoverRef}
            style={{
              position: 'absolute',
              top: 'calc(100% + 6px)',
              left: 0,
              background: '#fff',
              border: '1px solid rgba(0,0,0,0.1)',
              borderRadius: 12,
              boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
              padding: 10,
              zIndex: 20,
            }}
          >
            <ColorWheel size={140} value={activeColor} onChange={setActiveColor} />
          </div>
        )}
        <input
          type="range"
          min={MIN_LINE_WIDTH}
          max={MAX_LINE_WIDTH}
          value={activeLineWidth}
          onChange={(e) => setActiveLineWidth(Number(e.target.value))}
          aria-label="Brush width"
          title="Brush width"
          // accentColor themes the native range thumb/track-fill to match
          // the selected drawing color, instead of a fixed generic blue.
          style={{ width: 90, flexShrink: 0, accentColor: activeColor }}
        />
        <div style={{ flex: 1 }} />
        <button
          type="button"
          onClick={handleUndo}
          disabled={!canUndo}
          title="Undo"
          aria-label="Undo"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 30,
            height: 30,
            borderRadius: 8,
            border: '1px solid rgba(0,0,0,0.13)',
            background: 'transparent',
            color: canUndo ? '#666' : '#ccc',
            cursor: canUndo ? 'pointer' : 'default',
          }}
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          onClick={handleRedo}
          disabled={!canRedo}
          title="Redo"
          aria-label="Redo"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 30,
            height: 30,
            borderRadius: 8,
            border: '1px solid rgba(0,0,0,0.13)',
            background: 'transparent',
            color: canRedo ? '#666' : '#ccc',
            cursor: canRedo ? 'pointer' : 'default',
          }}
        >
          <Redo2 size={14} />
        </button>
        <button
          type="button"
          onClick={handleClear}
          title="Clear"
          aria-label="Clear"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 30,
            height: 30,
            borderRadius: 8,
            border: '1px solid rgba(0,0,0,0.13)',
            background: 'transparent',
            color: '#666',
            cursor: 'pointer',
          }}
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* Drawing surface — fixed size, no resize handle */}
      <div style={{ padding: '0 14px' }}>
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          style={{
            width: '100%',
            height: 'auto',
            display: 'block',
            touchAction: 'none', // without this, a touch-drag scrolls the page instead of drawing
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.12)',
            borderRadius: 8,
            cursor: 'crosshair',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
        />
      </div>

      {/* Footer actions */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '10px 14px 12px' }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            height: 34,
            padding: '0 14px',
            borderRadius: 9,
            border: '1px solid rgba(0,0,0,0.13)',
            background: 'transparent',
            color: '#666',
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleDone}
          disabled={!canSubmit}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            height: 34,
            padding: '0 14px',
            borderRadius: 9,
            border: 'none',
            background: canSubmit ? 'var(--acc)' : 'rgba(0,0,0,0.12)',
            color: '#fff',
            fontSize: 13.5,
            fontWeight: 600,
            cursor: canSubmit ? 'pointer' : 'default',
          }}
        >
          <Check size={14} />
          Done
        </button>
      </div>
    </div>
  );
}
