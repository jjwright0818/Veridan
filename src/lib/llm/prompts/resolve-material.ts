// Final-backup disambiguation for verifyProblemNumber (walkthrough.ts) —
// only ever reached when the deterministic problem_numbers-containment
// query finds MORE THAN ONE material with an item numbered N, which the
// earlier tiers (explicit scope, fallback material, name/embedding
// discovery) have no principled way to break a tie on. Real cost is
// small and bounded: candidate metadata (name, type, topics) plus each
// candidate's own already-extracted problem-N text is at most a few
// hundred to low-thousand tokens even for a large class — this call
// still never sees a candidate's FULL document content, only the one
// numbered item ingestion/extractNumberedItem already pulled out of it.
export interface MaterialCandidate {
  id: string;
  name: string;
  type: string;
  topics: string[];
  // The candidate's own actual extracted text for the problem number in
  // question (walkthrough.ts's extractNumberedItem — same extraction the
  // winning candidate gets once chosen, reused here) — empty string if
  // extraction found nothing for this candidate. This is what lets the
  // model content-match a student's exact quoted expression against the
  // real problem instead of guessing from name/type/topics alone.
  problemText: string;
}

const MAX_PROBLEM_TEXT_CHARS = 1500; // bounded per candidate — this is one problem's text, not a document

export function buildResolveMaterialPrompt(candidates: MaterialCandidate[], problemNumber: number): string {
  const candidateList = candidates
    .map((c) => {
      const text = c.problemText.trim();
      const truncated = text.length > MAX_PROBLEM_TEXT_CHARS ? `${text.slice(0, MAX_PROBLEM_TEXT_CHARS)}…` : text;
      const problemTextBlock = truncated
        ? `\n  problem ${problemNumber} text: """\n${truncated}\n  """`
        : `\n  problem ${problemNumber} text: (none extracted)`;
      return `- id: ${c.id}\n  name: "${c.name}"\n  type: "${c.type}"\n  topics: ${JSON.stringify(c.topics)}${problemTextBlock}`;
    })
    .join('\n');

  return `A student referenced problem/question ${problemNumber} in this class. More than one
material in this class has an item numbered ${problemNumber}, so the correct one can't
be determined by number alone — you're being asked to pick which specific
material the student actually means, using their own message plus what's
known about each candidate (name, type, the concepts it covers, AND the
actual text of problem ${problemNumber} as it appears in that candidate).

Candidates:
${candidateList}

Content-match FIRST: if the student's message quotes or paraphrases any
specific expression, number, phrase, or detail from one candidate's
problem ${problemNumber} text above and not the other's, that is the
strongest possible signal — prefer it over a vaguer signal from name/
type/topics alone. If no problem text was extracted for a candidate,
that candidate can still be picked on name/type/topics signal, but never
invent problem content it doesn't have.

Also read the student's message for any other real signal about which
one they mean — a concept they name, the kind of material they describe
(a lecture vs. a practice set), anything else that distinguishes the
candidates above. If nothing in their message actually points to one
candidate over another, say so honestly rather than guessing — a wrong
guess here opens the wrong problem for the student with no indication
anything went wrong, which is worse than asking.`;
}
