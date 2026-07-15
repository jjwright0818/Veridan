'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { clearMaterialFlag } from '@/lib/materials';
import type { FlaggedLine } from '@/lib/materials';
import MathText from './MathText';

interface ReviewStepperProps {
  itemId: string;
  flaggedLines: FlaggedLine[];
  onResolved: () => Promise<void>;
}

// One flagged line at a time rather than a full list — a teacher only
// ever engages with the single thing in front of them, not a wall of
// rows. Always operates on flaggedLines[0]: clearing a line removes it
// server-side and the parent refetches, so the "current" item is
// whatever's left at the front, no separate step-index to keep in sync.
export default function ReviewStepper({ itemId, flaggedLines, onResolved }: ReviewStepperProps) {
  const [rewriteText, setRewriteText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [initialCount, setInitialCount] = useState(0);

  const current = flaggedLines[0];

  useEffect(() => {
    if (flaggedLines.length > initialCount) setInitialCount(flaggedLines.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flaggedLines.length]);

  // Pre-filled with the AI's suggested reconstruction, not empty — raw
  // OCR/LaTeX source isn't something most teachers can read by eye (see
  // claude/implementation.md), so the suggestion is the actual starting
  // point, not the original text. Falls back to the original text if
  // there's no suggestion at all (e.g. a material processed before this
  // field existed) — an empty box reads as broken, not "nothing to add."
  useEffect(() => {
    setRewriteText(current?.suggestedText || current?.text || '');
  }, [current?.index, current?.suggestedText, current?.text]);

  if (!current) return null;

  async function resolve(rewrite?: string) {
    setSubmitting(true);
    await clearMaterialFlag(itemId, current.index, rewrite);
    await onResolved();
    setSubmitting(false);
  }

  const reviewedSoFar = initialCount - flaggedLines.length + 1;

  return (
    <section id="review">
      <div
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: '#bbb',
          marginBottom: 10,
        }}
      >
        Lines to check — {reviewedSoFar} of {initialCount}
      </div>
      <div
        style={{
          background: '#fff',
          border: '1px solid rgba(0,0,0,0.09)',
          borderRadius: 14,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {/* Original, rendered rather than shown as raw LaTeX source —
            unrendered escape sequences aren't readable to anyone, and a
            genuinely broken span will now visibly render as broken
            instead of just looking like confusing text. */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: '#999' }}>Original (as scanned)</span>
            <span
              title="Mathpix OCR confidence for this line"
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '2px 7px',
                borderRadius: 5,
                background: '#fef2f2',
                color: '#b91c1c',
              }}
            >
              {current.confidence.toFixed(2)}
            </span>
            {current.page !== undefined && (
              <span style={{ fontSize: 11.5, color: '#bbb' }}>around page {current.page}</span>
            )}
          </div>
          <div
            style={{
              fontSize: 14.5,
              color: '#666',
              lineHeight: 1.6,
              wordBreak: 'break-word',
              padding: '10px 12px',
              background: '#fafafa',
              borderRadius: 8,
            }}
          >
            <MathText text={current.text} />
          </div>

          {/* Answers "was this cut off or genuinely missing" — this line
              is one isolated fragment from Mathpix's line-by-line
              breakdown; whether it continues naturally right after (in
              the actual saved transcription) is otherwise invisible. Three
              distinct states, not a single present/absent line — "we
              couldn't check" is a different fact from "confirmed, this is
              the end," and showing nothing either way was the ambiguity
              that prompted this. */}
          <div style={{ fontSize: 13, lineHeight: 1.6, marginTop: 6, paddingLeft: 12 }}>
            {current.contextAfter.status === 'found' && (
              <span style={{ color: '#aaa' }}>
                <strong style={{ color: '#888' }}>Continue:</strong>{' '}
                <MathText text={current.contextAfter.text} />
              </span>
            )}
            {current.contextAfter.status === 'file-end' && (
              <strong style={{ color: '#888' }}>FILE END — nothing follows this in the saved document.</strong>
            )}
            {current.contextAfter.status === 'unknown' && (
              <span style={{ color: '#b45309' }}>
                <strong>Couldn&apos;t verify</strong> — check the original file to confirm nothing was
                cut off.
              </span>
            )}
          </div>
        </div>

        {/* AI's best reconstruction — this, not the raw text above, is
            what the teacher should actually be judging. */}
        {current.suggestedText && (
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#999', marginBottom: 6 }}>
              AI-suggested correction
            </div>
            <div
              style={{
                fontSize: 15,
                color: '#111',
                lineHeight: 1.6,
                wordBreak: 'break-word',
                padding: '10px 12px',
                background: 'rgba(91,78,245,0.05)',
                border: '1px solid rgba(91,78,245,0.15)',
                borderRadius: 8,
              }}
            >
              <MathText text={current.suggestedText} />
            </div>
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            padding: '10px 12px',
            background: '#fffbeb',
            border: '1px solid rgba(180,131,9,0.18)',
            borderRadius: 10,
            fontSize: 12.5,
            color: '#92660a',
          }}
        >
          <AlertTriangle size={14} strokeWidth={2} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            The box below is pre-filled with the AI&apos;s best guess — edit it, or leave it as-is.
            Saving it <strong>replaces</strong> this line entirely; it&apos;s not an edit
            suggestion for the OCR text. A full explanation in plain English is completely
            fine — you don&apos;t need exact notation or precise wording.
          </span>
        </div>

        <textarea
          value={rewriteText}
          onChange={(e) => setRewriteText(e.target.value)}
          placeholder="Describe what this should say, in your own words"
          rows={3}
          style={{
            width: '100%',
            fontSize: 13.5,
            color: '#222',
            border: '1px solid rgba(0,0,0,0.12)',
            borderRadius: 10,
            padding: '10px 12px',
            outline: 'none',
            resize: 'vertical',
            boxSizing: 'border-box',
            fontFamily: 'inherit',
          }}
        />

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button
            onClick={() => resolve()}
            disabled={submitting}
            title="Keep the original text exactly as scanned, ignore the suggestion above"
            style={{
              padding: '8px 16px',
              border: '1px solid rgba(0,0,0,0.12)',
              borderRadius: 8,
              background: '#fff',
              fontSize: 13,
              color: '#666',
              cursor: submitting ? 'default' : 'pointer',
              fontWeight: 500,
            }}
          >
            Keep original, ignore suggestion
          </button>
          <button
            onClick={() => resolve(rewriteText)}
            disabled={submitting || !rewriteText.trim()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 16px',
              border: 'none',
              borderRadius: 8,
              background: submitting || !rewriteText.trim() ? 'rgba(91,78,245,0.6)' : 'var(--acc)',
              fontSize: 13,
              color: '#fff',
              cursor: submitting || !rewriteText.trim() ? 'default' : 'pointer',
              fontWeight: 600,
            }}
          >
            <Check size={14} strokeWidth={2} />
            Save
          </button>
        </div>
      </div>
    </section>
  );
}
