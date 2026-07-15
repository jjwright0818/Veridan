// Second-opinion review for content Mathpix's own confidence score
// already flagged, plus description of any embedded images found in a
// DOCX. See claude/implementation.md — added after real uploads showed
// Mathpix's confidence tracks how canonical the notation looks, not
// whether the content is actually right: every false positive checked
// against the source document turned out to be correct, just informally
// notated. This is a cheaper, smarter filter on top of that raw signal,
// not a replacement for teacher review — anything it isn't sure about
// should still reach the teacher.
//
// Composed into buildClassifyAndReviewPrompt (classify-and-review.ts)
// alongside the classification instructions, rather than its own
// standalone call — the classification call already pays to send the
// full document as input, so folding review in gets it that same
// full-document context for free instead of paying for it twice.
export function buildReviewInstructions(hasLines: boolean, hasImages: boolean): string {
  const parts: string[] = [];

  if (hasLines) {
    parts.push(`Each numbered line below was already flagged by an OCR confidence
check as potentially uncertain. Most flagged lines turn out to be
completely correct — just informally notated (e.g. "x^2" instead of a
clean LaTeX exponent) rather than actually wrong. Use the full document
text above for context — surrounding sentences, nearby examples, and
section headings should help you tell what a flagged line actually
means, not just the isolated line by itself. For each line, decide: does
it look like complete, sensible text or math that a teacher would NOT
need to double-check, or does it look genuinely garbled, incomplete, or
mathematically implausible in a way that's worth a teacher's attention?
Be conservative — only mark needsReview true for a real problem, not a
stylistic one.

Also give a suggestedText for every line, regardless of your verdict —
a teacher who isn't fluent in reading raw LaTeX source has no way to
tell what a garbled line was supposed to say, so this is what gets shown
to them, not the raw OCR text. Your best reconstruction of what the line
actually says, informed by the rest of the document, written as clean,
valid LaTeX (using the same \\(...\\) or \\[...\\] delimiters) if it's
math, or plain sentence text if it's prose. If you can't confidently
reconstruct it even with the document's context, describe the general
topic instead of guessing at exact symbols (e.g. "a one-sided limit
notation, direction unclear" rather than inventing a specific formula).`);
  }

  if (hasImages) {
    parts.push(`Each numbered image below was found embedded in the document. Describe
what it shows in enough detail that someone who can't see it would
understand its content and purpose (e.g. a graph's shape and key
features, a diagram's labeled parts) — this description may be shown to
a teacher as a starting draft they can edit or replace.`);
  }

  return parts.join('\n\n');
}
