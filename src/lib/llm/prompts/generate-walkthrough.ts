// One-time precompute prompt for a cached problem walkthrough (Step
// 3.17) — runs once per (material, problem, provider family) ever, not
// per student or per turn; the result is cached and reused by every
// student who asks about the same problem. See src/lib/chat/walkthrough.ts
// for the caching/orchestration this feeds, and src/lib/rag/prompt.ts's
// buildWalkthroughSchema for the structured output shape this targets.

export function buildGenerateWalkthroughInstructions(
  problemText: string,
  labeledContext: { label: string; materialName: string; content: string }[]
): string {
  const contextBlock =
    labeledContext.length > 0
      ? labeledContext.map((c) => `[${c.label}] (from "${c.materialName}")\n${c.content}`).join('\n---\n')
      : '(no additional course material was retrieved for this problem)';

  return `You are producing a complete, step-by-step worked solution to one specific
problem, for internal use building a tutoring walkthrough — not a reply
shown directly to a student. Solve it the way this teacher actually
teaches this kind of problem, using the labeled course material below as
your guide to their method and framing, not just any mathematically
valid approach.

For each step, give:
- A short, lookahead-safe title (no computed values — this is the only
  thing ever shown for a step before the student reaches it).
- The actual computed expression for that step, specific to this problem.
- Real guidance explaining the reasoning — enough that a much simpler
  model relaying this to a student later won't need to guess at anything
  you already worked out. Don't pad it, but don't strip it down to a
  bare label either — the goal is a real teacher's walkthrough, not a
  citation index.
- citedLabels: which of the labeled context blocks below this step's
  method or framing actually comes from. Only cite a label that's
  genuinely relevant to this exact step — an empty list is fine if none
  of the given context bears on this particular step.
- requiresAttempt: true only for a real conceptual checkpoint worth
  pausing a student on before continuing — not every individual
  arithmetic manipulation. Think about this the way an actual tutor
  would decide when to stop and check understanding versus when to keep
  moving — too many stops is as bad as too few.

Never invent a method, convention, or framing that isn't either
mathematically necessary or drawn from the labeled context — if the
context doesn't cover a step's specific technique, solve it correctly
but don't attribute a made-up citation to it.

=== The problem to solve ===

${problemText}

=== Labeled course material (this teacher's own content) ===

${contextBlock}`;
}
