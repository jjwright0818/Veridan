'use client';

import katex from 'katex';

// Mathpix (and our own appended math-span extraction) wraps equations in
// standard delimiters — split on those and typeset only those spans,
// leaving surrounding prose as plain text. Renders the actual math
// instead of raw LaTeX source, which is unreadable to anyone (teacher or
// otherwise) who isn't fluent in reading escape sequences by eye.
const MATH_PATTERN = /\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$/g;

type Segment = { type: 'text'; value: string } | { type: 'math'; html: string };

function renderLatex(latex: string, displayMode: boolean): string {
  try {
    // throwOnError: false — a malformed span (like the stray artifacts
    // that make a line worth flagging in the first place) renders as a
    // visible error marker instead of crashing the whole review screen.
    // That's actually a clearer "something's wrong here" signal than
    // confusing unrendered text would be.
    return katex.renderToString(latex, { throwOnError: false, displayMode });
  } catch {
    return latex;
  }
}

function splitSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  MATH_PATTERN.lastIndex = 0;
  while ((match = MATH_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const [, inline, displayBracket, displayDollar] = match;
    const latex = inline ?? displayBracket ?? displayDollar ?? '';
    segments.push({ type: 'math', html: renderLatex(latex, inline === undefined) });
    lastIndex = MATH_PATTERN.lastIndex;
  }
  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return segments;
}

export default function MathText({ text }: { text: string }) {
  const segments = splitSegments(text);
  return (
    <>
      {segments.map((segment, i) =>
        segment.type === 'math' ? (
          <span key={i} dangerouslySetInnerHTML={{ __html: segment.html }} />
        ) : (
          <span key={i}>{segment.value}</span>
        )
      )}
    </>
  );
}
