'use client';

// Isolates MathLive's side-effecting import behind this file so it's
// only ever reached via next/dynamic(..., { ssr: false }) from
// FormulaKeyboard.tsx. `import 'mathlive'` registers the `<math-field>`
// custom element as a module side effect, and the registration code
// subclasses `HTMLElement` at module-evaluation time — confirmed by
// hand (`require('mathlive')` under plain Node throws "HTMLElement is
// not defined") — so this import must never be reachable from a
// statically-imported module. A 'use client' directive does NOT exempt
// a component from Next's server-render pass; see FormulaKeyboard.tsx's
// dynamic import for the actual SSR boundary.
import 'mathlive';
import type { MathfieldElement } from 'mathlive';
import { useEffect, useRef } from 'react';

// React 19 moved the JSX typing namespace off the bare global `JSX`
// and onto `React.JSX` — augmenting via `declare global { namespace
// JSX {...} }` (the pre-19 pattern) silently fails to merge under the
// @types/react version this repo is on ("Property 'math-field' does
// not exist on type 'JSX.IntrinsicElements'" from tsc), so this targets
// the nested namespace inside the "react" module instead, which is
// what actually gets picked up.
declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- required shape for augmenting React's JSX.IntrinsicElements; there's no ES2015-module equivalent for this
  namespace JSX {
    interface IntrinsicElements {
      'math-field': React.DetailedHTMLProps<React.HTMLAttributes<MathfieldElement>, MathfieldElement>;
    }
  }
}

interface MathFieldInputProps {
  // Handed a live MathfieldElement once the custom element upgrades —
  // FormulaKeyboard.tsx holds this in its own ref/state and drives the
  // field (insert/executeCommand/getValue/setValue) from the button
  // grid.
  mathfieldRef: (el: MathfieldElement | null) => void;
  // Fires on MathLive's 'input' custom event (near-every keystroke) —
  // used by FormulaKeyboard.tsx only to know whether the field has
  // content (Insert button enabled state), not as a controlled-value
  // pattern.
  onInput: (latex: string) => void;
  // Best-effort Enter interception, mirroring the old staging-<input>
  // behavior where Enter confirmed the formula instead of inserting a
  // newline. Attached via a native addEventListener directly on the
  // host element (not a React onKeyDown prop) since MathLive renders
  // into its own Shadow DOM internals with their own keyboard handling
  // (arrow-key navigation between fraction/exponent slots, its own
  // Return behavior) — whether "Enter" still reaches this listener at
  // all, vs. being fully consumed inside the shadow tree first, is
  // UNVERIFIED (no browser available in this environment). See
  // FormulaKeyboard.tsx / the report for the manual-QA callout.
  onEnter: () => void;
}

export default function MathFieldInput({ mathfieldRef, onInput, onEnter }: MathFieldInputProps) {
  const elRef = useRef<MathfieldElement | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    // Suppress MathLive's own built-in popup virtual keyboard — this
    // app has its own custom button grid immediately below the field,
    // and the two would visually clash if MathLive's auto-appeared on
    // focus too.
    el.mathVirtualKeyboardPolicy = 'manual';

    function handleInput() {
      onInput(el!.getValue());
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        onEnter();
      }
    }
    el.addEventListener('input', handleInput);
    el.addEventListener('keydown', handleKeyDown);
    return () => {
      el.removeEventListener('input', handleInput);
      el.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onInput/onEnter are stable enough for this listener's lifetime; re-binding per-render isn't needed
  }, []);

  return (
    <>
      {/* Hides MathLive's own built-in virtual-keyboard-toggle icon (the
          on-screen keyboard grid icon) via its exposed shadow-DOM `part`
          name — this app already has its own custom button grid below
          the field, so that overlay is redundant. Deliberately does NOT
          touch `[part=menu-toggle]` (the "≡" icon) — that one stays.
          CSS ::part() is used instead of a DOM/JS toggle so this survives
          MathLive's own re-renders (it regenerates the toggle markup via
          innerHTML on layout changes). */}
      <style>{'math-field::part(virtual-keyboard-toggle) { display: none !important; }'}</style>
      <math-field
        ref={(el: MathfieldElement | null) => {
          elRef.current = el;
          mathfieldRef(el);
        }}
        style={{
          display: 'block',
          width: '100%',
          fontSize: 19,
          padding: '10px 14px',
          border: 'none',
          borderTop: '1px solid rgba(0,0,0,0.06)',
          borderBottom: '1px solid rgba(0,0,0,0.06)',
          outline: 'none',
          background: 'var(--surface2, #f8f8f8)',
          color: '#111',
        }}
      />
    </>
  );
}
