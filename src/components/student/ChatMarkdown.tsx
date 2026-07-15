'use client';

import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

// Renders assistant chat messages as actual formatted text + typeset
// math, not raw Markdown/LaTeX source — the same class of bug as the
// unrendered OCR text in the teacher review screen (see MathText.tsx),
// but needing full Markdown structure (headers, bold, lists) on top of
// math, not just inline equation spans, so this uses a real Markdown
// renderer rather than the hand-rolled splitter that's sufficient there.
//
// The prompt asks the model for $...$/$$...$$ math delimiters (what
// remark-math expects), but models don't always follow formatting
// instructions exactly — normalize \(...\)/\[...\] to dollar delimiters
// defensively so it renders correctly either way.
function normalizeMathDelimiters(text: string): string {
  return text
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => `$${inner}$`);
}

export default function ChatMarkdown({ content }: { content: string }) {
  return (
    <div className="chat-markdown">
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
        {normalizeMathDelimiters(content)}
      </ReactMarkdown>
    </div>
  );
}
