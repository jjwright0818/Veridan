'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowLeft, ArrowRight, Delete, X } from 'lucide-react';
import type { MathfieldElement } from 'mathlive';

// Calculator/Desmos-style entry panel that lives above the composer,
// not inside it. v2 — now a genuine cursor-aware math editor backed by
// MathLive's <math-field> custom element: the area the student types
// IN is itself the live-rendered surface (no separate plain-text
// staging input + katex preview <div> like v1), and structural tokens
// (e.g. "/") convert immediately (a MathLive default, not something
// built here). MathLive is loaded via MathFieldInput.tsx, dynamically
// imported with ssr:false below — its side-effecting `import 'mathlive'`
// touches HTMLElement/customElements, which don't exist during Next's
// server-render pass of client components, and this module is reachable
// from Composer.tsx's static top-level import of this file.
const MathFieldInput = dynamic(() => import('./MathFieldInput'), {
  ssr: false,
  loading: () => <div style={{ height: 56, borderTop: '1px solid rgba(0,0,0,0.06)', borderBottom: '1px solid rgba(0,0,0,0.06)' }} />,
});

interface FormulaKeyboardProps {
  // Raw LaTeX (unwrapped — no surrounding $...$). The caller decides
  // how to wrap/splice it into whatever it owns.
  onInsert: (latex: string) => void;
  onClose: () => void;
}

// Each key describes the literal LaTeX token/snippet to insert into the
// math-field via mathfield.insert(). `placeholder: true` marks snippets
// that contain a MathLive placeholder slot (a bare `{}` or `#0`/`#1`)
// and should land the cursor inside it (InsertOptions.selectionMode:
// 'placeholder') rather than after the whole inserted span, which is
// the right default for a plain token like a digit or operator.
interface KeyDef {
  key: string;
  label: string;
  insert: string;
  placeholder?: boolean;
  title?: string;
  ariaLabel?: string;
}

// Each of these inserts a REAL, already-matched pair of parens with a
// real \placeholder{} atom between them — deliberately not a bare
// trailing "(" left for MathLive's smart-fence/ghost-close-paren
// mechanism to auto-complete. Confirmed live (via a standalone MathLive
// harness, since this matters at the runtime-behavior level, not just
// API-shape) that a bare "\cos(" leaves the closing paren as a
// non-committed "ghost" (opacity-only, excluded from getValue()) whose
// eventual auto-commit — triggered by the *next* insert — lands new
// content AFTER the newly-real "()" instead of inside it (observed:
// "\cos(" + insert "7" => "\cos()7", not "\cos(7)"). That misplacement
// is also what was producing the reported over-wide highlight: with the
// argument never becoming a well-formed bounded group, MathLive's
// caret-contains-highlight box (the light background it draws around
// the group the caret is inside) walks up to a much larger ancestor
// instead of just the function's own argument box. Inserting the
// placeholder explicitly sidesteps both: the parens are real from the
// first insert, so the highlight box (and every following insert) stays
// correctly scoped to just the argument.
const FUNCTION_KEYS: KeyDef[] = [
  { key: 'sin', label: 'sin', insert: '\\sin(\\placeholder{})', placeholder: true },
  { key: 'cos', label: 'cos', insert: '\\cos(\\placeholder{})', placeholder: true },
  { key: 'tan', label: 'tan', insert: '\\tan(\\placeholder{})', placeholder: true },
  { key: 'ln', label: 'ln', insert: '\\ln(\\placeholder{})', placeholder: true },
  { key: 'log', label: 'log', insert: '\\log(\\placeholder{})', placeholder: true },
  { key: 'pi', label: 'π', insert: '\\pi', ariaLabel: 'pi' },
];

const STRUCTURE_KEYS: KeyDef[] = [
  { key: 'exp2', label: 'x²', insert: '^2', ariaLabel: 'squared' },
  // Same reasoning as the FUNCTION_KEYS placeholder fix above: a bare
  // '^{}' has no actual \placeholder{} atom inside the superscript slot,
  // so MathLive's selectionMode:'placeholder' search finds nothing to
  // select and falls back to placing the (collapsed) cursor AFTER the
  // whole inserted span — i.e. at the baseline, to the right of the
  // superscript, not raised up into it. Confirmed live: clicking this
  // button left the caret at the baseline and a following keystroke
  // landed after the "^{}" instead of inside it (e.g. typing "3" gave
  // "^{}3", not "^{3}"). Using an explicit \placeholder{} inside the
  // braces gives selectionMode:'placeholder' a real target, so the
  // caret jumps up into the (visibly dashed-box) superscript slot
  // immediately, matching the function-button fix's behavior.
  { key: 'expn', label: 'x^', insert: '^{\\placeholder{}}', placeholder: true, ariaLabel: 'exponent' },
  // Secondary affordance now that live "/" -to-fraction conversion is
  // the primary path (a MathLive default) — still useful for a
  // fraction typed without an explicit "/", e.g. after a function call.
  { key: 'frac', label: 'a/b', insert: '\\frac{#0}{#1}', placeholder: true, ariaLabel: 'fraction' },
  { key: 'sqrt', label: '√', insert: '\\sqrt{#0}', placeholder: true, ariaLabel: 'square root' },
  { key: 'lparen', label: '(', insert: '(' },
  { key: 'rparen', label: ')', insert: ')' },
];

const OPERATOR_KEYS: KeyDef[] = [
  { key: 'plus', label: '+', insert: '+' },
  { key: 'minus', label: '−', insert: '-', ariaLabel: 'minus' },
  { key: 'times', label: '×', insert: '\\times', ariaLabel: 'times' },
  { key: 'div', label: '÷', insert: '\\div', ariaLabel: 'divide' },
  { key: 'eq', label: '=', insert: '=' },
];

// Digits plus a plain "x" variable key — same category/behavior as a
// digit (a literal character inserted at the cursor via
// InsertOptions.selectionMode:'after', no placeholder slot), just not a
// numeral. Appended last so it lands in the otherwise-half-empty final
// row of the 3-column digit grid below (0, ., x).
const DIGIT_KEYS: KeyDef[] = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', 'x'].map((d) => ({
  key: d,
  label: d,
  insert: d,
}));

function KeyButton({
  def,
  onPress,
  wide,
}: {
  def: KeyDef;
  onPress: (def: KeyDef) => void;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      title={def.title}
      aria-label={def.ariaLabel ?? def.label}
      onMouseDown={(e) => e.preventDefault()} // keep focus (and selection) on the math-field
      onClick={() => onPress(def)}
      style={{
        gridColumn: wide ? 'span 2' : undefined,
        height: 34,
        borderRadius: 8,
        border: '1px solid rgba(0,0,0,0.1)',
        background: '#fff',
        color: '#333',
        fontSize: 14,
        fontWeight: 500,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLElement).style.background = 'rgba(0,0,0,0.04)';
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = '#fff';
      }}
    >
      {def.label}
    </button>
  );
}

export default function FormulaKeyboard({ onInsert, onClose }: FormulaKeyboardProps) {
  const mathfieldElRef = useRef<MathfieldElement | null>(null);
  // Mirrors mathfieldElRef but as state — the dynamic import + custom
  // element upgrade both resolve asynchronously after this component's
  // own first render, so a plain ref alone wouldn't trigger the
  // autofocus effect below at the right time. This flips exactly once,
  // from false to true, when the field actually becomes usable.
  const [fieldReady, setFieldReady] = useState(false);
  // Tracks whether the field has any content, fed by MathFieldInput's
  // 'input' event — replaces v1's `raw.trim()` checks (Insert
  // enabled/disabled) now that the LaTeX string itself isn't held in
  // this component's own state.
  const [isEmpty, setIsEmpty] = useState(true);

  function handleMathfieldRef(el: MathfieldElement | null) {
    mathfieldElRef.current = el;
    setFieldReady(el !== null);
  }

  // Autofocus once the math-field has actually mounted (see fieldReady
  // above) so a student can start typing immediately — replaces v1's
  // unconditional focus-on-mount effect, which assumed the staging
  // <input> was already present in the DOM synchronously.
  useEffect(() => {
    if (fieldReady) {
      mathfieldElRef.current?.focus();
    }
  }, [fieldReady]);

  function applyInsert(def: KeyDef) {
    // Explicit selectionMode either way — MathLive's own default (when
    // omitted) selects the just-inserted content rather than placing the
    // cursor after it, which read as "everything highlighted" for a
    // plain token like a digit or "tan(" with nothing to select into.
    // 'after' is the correct default for a plain token; 'placeholder'
    // is only for a snippet that actually contains a fillable slot.
    mathfieldElRef.current?.insert(def.insert, { selectionMode: def.placeholder ? 'placeholder' : 'after' });
  }

  function handleBackspace() {
    mathfieldElRef.current?.executeCommand('deleteBackward');
  }

  // Pure cursor navigation — moves the caret one position without
  // deleting or inserting anything, so a student can step into an
  // already-typed set of parens or past a placeholder instead of only
  // being able to tap-to-place the caret. Same executeCommand pattern as
  // handleBackspace above; 'moveToNextChar'/'moveToPreviousChar' are
  // real Selector keys in MathLive's own Commands map (confirmed against
  // node_modules/mathlive/types/commands.d.ts), not guessed names.
  function handleMoveLeft() {
    mathfieldElRef.current?.executeCommand('moveToPreviousChar');
  }

  function handleMoveRight() {
    mathfieldElRef.current?.executeCommand('moveToNextChar');
  }

  function handleClear() {
    mathfieldElRef.current?.setValue('');
    setIsEmpty(true);
  }

  function handleInsertClick() {
    const latex = mathfieldElRef.current?.getValue() ?? '';
    if (!latex.trim()) return;
    onInsert(latex);
  }

  function handleFieldInput(latex: string) {
    setIsEmpty(!latex.trim());
  }

  return (
    <div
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
      {/* Header — mirrors MaterialPanel's sticky header treatment */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '12px 14px',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          gap: 10,
        }}
      >
        <span style={{ flex: 1, fontSize: 14.5, fontWeight: 600, color: '#111' }}>Formula</span>
        <button
          onClick={onClose}
          style={{ display: 'flex', color: '#bbb', background: 'none', border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0 }}
        >
          <X size={16} />
        </button>
      </div>

      {/* Live math-field — the surface itself IS the live-rendered
          typeset math now (typing "x^2" shows a real in-place
          superscript as you type, "/" converts immediately into a
          fraction structure). Replaces v1's plain-text staging <input>
          plus separate katex.renderToString preview <div> entirely. */}
      <MathFieldInput mathfieldRef={handleMathfieldRef} onInput={handleFieldInput} onEnter={handleInsertClick} />

      {/* Key grid — everything visible at once (no tab/toggle): functions,
          then structure tokens, then a digit+operator pad, then cursor
          nav, then backspace/clear/insert. Reverts the earlier tabbed
          functions/x²-√-() panel per founder feedback — students found
          switchable panels confusing, and the full set fits fine as a
          plain stack of grouped rows. */}
      <div style={{ padding: '10px 14px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 }}>
          {FUNCTION_KEYS.map((def) => (
            <KeyButton key={def.key} def={def} onPress={applyInsert} />
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 }}>
          {STRUCTURE_KEYS.map((def) => (
            <KeyButton key={def.key} def={def} onPress={applyInsert} />
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {/* Digits + "x" (calculator layout) on the left, operators stacked on the right */}
          <div style={{ flex: 3, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {DIGIT_KEYS.map((def) => (
              <KeyButton key={def.key} def={def} onPress={applyInsert} />
            ))}
          </div>
          <div style={{ flex: 2, display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, alignContent: 'start' }}>
            {OPERATOR_KEYS.map((def) => (
              <KeyButton key={def.key} def={def} onPress={applyInsert} wide={def.key === 'eq'} />
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
          {/* Pure cursor navigation — moves the caret without editing
              content; see handleMoveLeft/handleMoveRight. */}
          <button
            type="button"
            onClick={handleMoveLeft}
            aria-label="Move cursor left"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              flex: 1,
              height: 36,
              borderRadius: 9,
              border: '1px solid rgba(0,0,0,0.13)',
              background: 'transparent',
              color: '#666',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            onClick={handleMoveRight}
            aria-label="Move cursor right"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              flex: 1,
              height: 36,
              borderRadius: 9,
              border: '1px solid rgba(0,0,0,0.13)',
              background: 'transparent',
              color: '#666',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Backspace"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              flex: 1,
              height: 36,
              borderRadius: 9,
              border: '1px solid rgba(0,0,0,0.13)',
              background: 'transparent',
              color: '#666',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Delete size={14} />
            Backspace
          </button>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            onClick={handleClear}
            style={{
              flex: 1,
              height: 36,
              borderRadius: 9,
              border: '1px solid rgba(0,0,0,0.13)',
              background: 'transparent',
              color: '#666',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Clear
          </button>
          <button
            type="button"
            onClick={handleInsertClick}
            disabled={isEmpty}
            style={{
              flex: 2,
              height: 36,
              borderRadius: 9,
              border: 'none',
              background: isEmpty ? 'rgba(0,0,0,0.12)' : 'var(--acc)',
              color: '#fff',
              fontSize: 13.5,
              fontWeight: 600,
              cursor: isEmpty ? 'default' : 'pointer',
            }}
          >
            Insert
          </button>
        </div>
      </div>
    </div>
  );
}
