// One call, one full-document input: classification and the flagged-
// content second opinion used to run as two separate OpenAI calls, each
// paying to send the document text as input. Since classification
// already needs the full text, folding review in here means that input
// gets paid for once, not twice — and the review portion gets full-
// document context as a side effect, which it never had as a standalone
// call. See claude/implementation.md.
import { buildClassificationInstructions } from './extract-material';
import { buildReviewInstructions } from './review-flagged';

export function buildClassifyAndReviewPrompt(
  existingSections: { id: string; title: string; itemNames: string[] }[],
  existingTopics: string[],
  hasLines: boolean,
  hasImages: boolean
): string {
  const parts: string[] = [
    `You are processing a teacher's course material for a retrieval system.
The document's full text content is provided below — it has already
been extracted, you do not need to reproduce it.`,
    buildClassificationInstructions(existingSections, existingTopics),
  ];

  const reviewInstructions = buildReviewInstructions(hasLines, hasImages);
  if (reviewInstructions) parts.push(reviewInstructions);

  parts.push(`Output ONLY a single JSON object, no other text, with this exact shape
(note: no "content" field — you already have the text, do not repeat it):
{
  "sectionId": string | null,
  "newSectionTitle": string | null,
  "type": string,
  "name": string,
  "taughtDate": string | null,
  "dueDate": string | null,
  "closesDate": string | null,
  "access": "Students" | "Bot only" | "Hidden",
  "prerequisites": string[],
  "topics": string[],
  "problemNumbers": number[],
  "lineVerdicts": [{ "index": number, "needsReview": boolean, "suggestedText": string }, ...],
  "imageDescriptions": [{ "index": number, "description": string }, ...]
}
Include an entry in lineVerdicts for every flagged line given, and in
imageDescriptions for every image given — empty arrays if none of that
type were provided.`);

  return parts.join('\n\n');
}
