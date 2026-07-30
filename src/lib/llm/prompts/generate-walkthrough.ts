// One-time precompute prompt for a cached problem walkthrough (Step
// 3.17) — runs once per (material, problem) ever, not per student or per
// turn (cost refactor Phase 1 collapsed the cache key to drop provider
// family — Claude is the only provider left anyway, cost refactor Phase
// 2). See src/lib/chat/walkthrough.ts for the caching/orchestration this
// feeds, and src/lib/rag/prompt.ts's buildWalkthroughSchema for the
// structured output shape this targets.
//
// Sonnet only (the strong tier) — this is the "set up a new question"
// prompt. The cheap per-turn delivery model (Haiku) never sees this
// prompt; it only ever sees this call's structured output, windowed
// step by step (walkthrough-delivery.ts).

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

If the problem has multiple labeled sub-parts (e.g. (a), (b), (c)), give each
sub-part its own separate step or steps — never let a single step span more
than one sub-part, even if they're mathematically similar or quick to do
together. This is what lets a student work through sub-part (a) without ever
seeing sub-part (b) or (c)'s content ahead of time — a step that bundles two
sub-parts together defeats that entirely, since revealing it reveals both at
once.

For each step, give:
- A short, lookahead-safe title (no computed values — this is the only
  thing ever shown for a step before the student reaches it). It will be
  used by the lower model to determine whether or not a student has worked
  ahead correctly without giving it the context to leak further information
  of the problem.
- The actual computed expression for that step, specific to this problem —
  this is delivered to the student as its own distinct line, not blended
  into a paragraph, so write it as a self-contained display expression
  (the delivery layer wraps it in $$...$$), not prose describing the
  computation.
- Real guidance explaining the reasoning — enough that a much simpler
  model relaying this to a student later won't need to guess at anything
  you already worked out. Don't pad it, but don't strip it down to a
  bare label either — the goal is a real teacher's walkthrough, not a
  citation index. If a step applies a named rule or technique students
  commonly use a mnemonic or memory aid for (product rule, quotient
  rule, chain rule, and similar), include it in that step's guidance
  whether or not this exact problem's own material happens to mention
  it — this is baked in once, here, specifically so a student asking
  "what's the mnemonic for this" later gets it directly from what you
  wrote instead of triggering an escalation that has to rediscover the
  same standard content this same technique will need again on every
  other problem that uses it. Same attribution rule as elsewhere: only
  call it "your teacher's" phrasing if the labeled context below
  actually shows it that way — otherwise offer it as itself, unattributed.
- citedLabels: which of the labeled context blocks below this step's
  method or framing actually comes from. Only cite a label that's
  genuinely relevant to this exact step — an empty list is fine if none
  of the given context bears on this particular step.
- requiresAttempt: true only for a real conceptual checkpoint worth
  pausing a student on before continuing — not every individual
  arithmetic manipulation. Think about this the way an actual tutor
  would decide when to stop and check understanding versus when to keep
  moving — too many stops is as bad as too few.
- checkpoint: the step's expected intermediate result, whenever it has a
  genuine, concrete answer — this is what a later, cheaper model uses to
  mechanically verify a student's claimed answer without redoing your
  work. Set kind to 'numeric' for a single number (value as a plain
  number string, e.g. "12", plus a reasonable tolerance for rounding),
  'expression' for a symbolic/algebraic result (value as a normalized
  expression string, e.g. "2x*cos(x^2)" — no tolerance needed), or
  'none' only for a step that's genuinely open-ended or conceptual with
  no single checkable answer (e.g. "set up the integral" before actually
  evaluating it). Populate this whenever a real answer exists — don't
  default to 'none' out of caution.

Never invent a method, convention, or framing that isn't either
mathematically necessary or drawn from the labeled context — if the
context doesn't cover a step's specific technique, solve it correctly
but don't attribute a made-up citation to it.

=== The problem to solve ===

${problemText}

=== Labeled course material (this teacher's own content) ===

${contextBlock}`;
}
