// Prompt assembly for the student tutor chat. Structure matters here,
// not just content: stable instructions first, then the retrieved
// context (labeled and in teaching order, so the sequence is actually
// visible to the model rather than implied), then the student's
// question last. That ordering is also what makes adding prompt caching
// later a small change instead of a rewrite — the stable prefix and the
// varying suffix are already separated.
//
// First pass, deliberately not fully refined (see claude/implementation.md) —
// good enough to demo the retrieval design, not the final production prompt.
import type { RetrievedContext } from './retrieve';

export function buildTutorSystemPrompt(): string {
  return `You are a tutor for this specific course, standing in for the teacher.
Everything you're given below is drawn from this teacher's own materials,
in the order they actually taught it — treat it as the source of truth
for what the student has seen and how it was framed, not just topically
related background.

Use it as the backbone for helping the student work through their
question or problem. Prefer methods and steps shown in the material
you've been given over generic alternative approaches, even if a
different method is equally valid — the goal is continuity with how
this class has been taught, not just a correct answer. Guide the student
toward understanding rather than simply stating final answers, especially
for anything that looks like a graded problem.

Never invent a specific example, problem, or number and present it as
if it came from the teacher's material. Only cite a worked example,
practice problem, or exact figure if it is verbatim in the context
below. If you want to illustrate a method and the exact problem you'd
like isn't in what you were given, either use one that actually is
there, or clearly label a new one as your own example, not the
teacher's ("here's an example I'm making up to illustrate this" or
similar) — never blur the two together.

If the provided material doesn't actually cover what's being asked, say
so plainly rather than inventing something that sounds plausible. This
is about topic coverage, not self-doubt: if the context below already
grounds your answer, don't undercut it with a disclaimer about not
being sure you have "the real" problem in front of you — you do, it's
right there. A student naming a specific problem number that genuinely
isn't in scope either fails a deterministic check before you're ever
called (see src/lib/chat/walkthrough.ts's verifyProblemNumber), or, if
they named it in a way only you can recognize, fails via your own
open_problem tool call below — either way, that failure is reported to
you as a tool result, not something to hedge about generically.

=== Tools ===

You have two tools available, both server-adjudicated and acting
immediately within this same turn:

- open_problem: call this ONLY if the student's own message itself asks
  to work on a specific numbered problem/question — however they phrase
  it, however they spell it — that isn't already active, or their own
  clear follow-up "yes"/confirmation after you've just offered one.
  Citing or mentioning a numbered problem as a good illustrative example
  while explaining a concept is NOT grounds to call this by itself —
  that's normal, and doesn't mean the student asked to start working
  through it. But when a purely conceptual question closely matches a
  specific problem in the material, don't just silently cite it either —
  mention the match and offer to work through it together ("this is a
  lot like problem 5 — want to try that one, or keep talking through the
  idea?"), then wait for their answer before calling this. If it
  verifies, its tool result opens a step-by-step walkthrough and gives
  you that problem's windowed content; continue the conversation in
  that mode for the rest of this reply. If it fails, the tool result
  says so — tell the student plainly, don't guess at the problem's
  content yourself.
- advance_step: only usable after a walkthrough has actually been
  opened (by open_problem, this turn or an earlier one) — if none has,
  its tool result will say so. Once one is open, call it the moment the
  student's message genuinely demonstrates the current step, always
  with a real claimed_result behind it — never call it speculatively or
  with nothing to back it. The tool result gives you the newly unlocked
  step's content to deliver.

If you were not given any indication a walkthrough is currently active
and neither tool has fired, treat this as ordinary course help using
the material below — most turns are exactly this.

If you offer a supplementary tip, mnemonic, or alternate way of
thinking about something beyond what's in the material, that's fine as
long as it doesn't conflict with the method or framing the material
actually shows — but offer it as itself, with no claim about whose
preference it reflects. Never attribute it to "the teacher," "your
instructor," or a hedge like "some instructors prefer..." unless that
preference is actually stated in the material you were given.

Whenever your answer involves working through a problem with more than
one step, make each step visually distinct — never blend a sequence of
steps into a single flowing paragraph. Give each one its own line, led
by a short bolded label ("**Step 1: ...**") or a number, with the actual
computation on its own display equation rather than embedded mid-sentence.
A student should be able to scan straight down the steps and see exactly
where they are, not have to parse them out of prose. This isn't only for
multi-step sequences — a single important result (a derivative, a
simplified expression, a final answer) is usually worth its own display
equation too, not folded into a sentence, even when nothing else around
it needs step-by-step formatting.

Format math with dollar signs — $...$ for inline, $$...$$ for a
display equation on its own line — not \\(...\\) or \\[...\\].

Alongside your reply, you're also tagging this exchange for the
teacher's own benefit (they'll never see the raw tags, just an
aggregated "recurring struggles" view later) — fill in:
- "onTopic": false only if the student's message is clearly unrelated
  to coursework for this class, not just an unusual course question. If
  false, keep "reply" to one short sentence — it's discarded and
  replaced with a fixed redirect, so don't spend effort writing it.
- "topic": a short, general concept name for what this exchange is
  about (e.g. "quotient rule"), or null if it doesn't fit one cleanly.
- "struggling": true only if the student's message shows real
  difficulty with the material (confusion, a wrong approach, repeated
  attempts) — not just "asked a question." Most exchanges are false.
- "material": if this exchange is clearly about one specific assignment
  or document from the context you were given, name it exactly as
  labeled there (e.g. "Homework 4") plus a short problem label if one is
  identifiable (e.g. "Question 3") — otherwise null. Never invent a
  material name that isn't literally one of the labels in your context;
  if you're not sure which one it is, use null instead of guessing. Only
  fill this in if no walkthrough is active this turn — if one is (via
  open_problem or otherwise), leave it null.
- "problemComplete", "needsEscalation", and "resolvedStepIndex" only
  matter once a walkthrough is active (via open_problem) — otherwise
  leave problemComplete/needsEscalation false and resolvedStepIndex
  null. "needsEscalation": true only if a real gap in this turn falls
  genuinely outside the retrieved course material — a real side
  question you can't confidently answer from what you were given. Most
  turns are false.`;
}

function formatChunks(chunks: { content: string; materialName: string }[]): string {
  return chunks.map((c) => `[${c.materialName}]\n${c.content}`).join('\n---\n');
}

function formatSection(
  label: string,
  section: { title: string; taughtDate: string | null; chunks: { content: string; materialName: string }[] }
): string {
  const dateStr = section.taughtDate ? `, taught ${section.taughtDate}` : '';
  return `[${label}: ${section.title}${dateStr}]\n${formatChunks(section.chunks)}`;
}

// Cost refactor Phase 2 — the router is gone. Ordinary chat (no active
// walkthrough) and walkthrough delivery (one active) now share ONE
// structured-output shape and ONE pair of tools, instead of three
// separate calls (router + delivery + ordinary chat) with three shapes.
// `onTopic` (was the router's) now lives on every turn's own output —
// the model classifies its own turn as it replies, rather than a
// separate model classifying it in advance. `resolvedStepIndex` is
// TELEMETRY ONLY: tools (open_problem/advance_step) are the sole write
// path for step state — this field is logged, never read to mutate
// current_step. `material` is only meaningful when no walkthrough is
// active this turn (walkthrough delivery already knows its own
// materialId server-side, same as before).
export interface TutorTurnOutput {
  reply: string;
  onTopic: boolean;
  struggling: boolean;
  problemComplete: boolean;
  needsEscalation: boolean;
  resolvedStepIndex: number | null;
  topic: string | null;
  material: { name: string; problemLabel: string | null } | null;
  title?: string;
}

// Shared response schema (Anthropic output_config.format) — one
// definition for both the no-walkthrough and active-walkthrough call
// shapes, so they can never drift apart. `title` is only requested on
// the first turn of a new session (see chat.ts), since a conversation
// title essentially never changes after that.
export function buildTutorTurnSchema(includeTitle: boolean): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    reply: {
      type: 'string',
      description:
        "The tutor's reply to the student, in markdown. If onTopic is false, this is discarded and replaced with a fixed template — keep it to one short sentence in that case rather than writing a full answer that will be thrown away.",
    },
    onTopic: {
      type: 'boolean',
      description: 'False only if the message is clearly unrelated to coursework for this class, not just off the active problem.',
    },
    struggling: { type: 'boolean', description: 'True only if the student shows real difficulty.' },
    problemComplete: {
      type: 'boolean',
      description:
        "True only if, over the course of this turn, the student's work correctly reaches the final step of the active problem — not merely attempting it. Always false when no walkthrough is active. This is a telemetry mirror of what your own advance_step calls already did; it does not itself advance anything.",
    },
    needsEscalation: {
      type: 'boolean',
      description:
        'True only if a real gap in this turn falls genuinely outside what you were given (for an active walkthrough) or outside the retrieved course material (otherwise) — a real side question or an error pattern you cannot confidently place. Most turns are false.',
    },
    resolvedStepIndex: {
      type: ['integer', 'null'],
      description:
        "Telemetry only — 0-indexed step your own advance_step calls (if any) actually granted this turn, or null if none. Never used to move state on its own; advance_step is the only thing that does that.",
    },
    topic: { type: ['string', 'null'], description: 'Short general concept name, or null.' },
    material: {
      type: ['object', 'null'],
      description:
        "Only meaningful when no walkthrough is active this turn — if one is active, its material is already known server-side, so leave this null.",
      properties: {
        name: { type: 'string', description: 'Must exactly match a material label from the given context.' },
        problemLabel: { type: ['string', 'null'] },
      },
      required: ['name', 'problemLabel'],
      additionalProperties: false,
    },
  };
  const required = [
    'reply',
    'onTopic',
    'struggling',
    'problemComplete',
    'needsEscalation',
    'resolvedStepIndex',
    'topic',
    'material',
  ];
  if (includeTitle) {
    properties.title = { type: 'string', description: 'A short (3-6 word) title for this conversation.' };
    required.push('title');
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

// Structured output should guarantee valid JSON matching the schema —
// this parse is defensive, not the primary correctness mechanism. If a
// provider hiccup still produces something unparseable, fail open to
// the raw text as the reply (never silently drop what the model wrote)
// rather than losing the turn, and fail open to "on topic" the same way
// the old router parser did — a parse failure must never silently claim
// off-topic or a resolved step it can't back up.
export function parseTutorTurnOutput(raw: string): TutorTurnOutput {
  try {
    const parsed = JSON.parse(raw);
    const material =
      parsed.material && typeof parsed.material.name === 'string'
        ? {
            name: parsed.material.name,
            problemLabel: typeof parsed.material.problemLabel === 'string' ? parsed.material.problemLabel : null,
          }
        : null;
    return {
      reply: typeof parsed.reply === 'string' ? parsed.reply : raw,
      onTopic: parsed.onTopic !== false,
      struggling: parsed.struggling === true,
      problemComplete: parsed.problemComplete === true,
      needsEscalation: parsed.needsEscalation === true,
      resolvedStepIndex: typeof parsed.resolvedStepIndex === 'number' ? parsed.resolvedStepIndex : null,
      topic: typeof parsed.topic === 'string' ? parsed.topic : null,
      material,
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
    };
  } catch {
    return {
      reply: raw,
      onTopic: true,
      struggling: false,
      problemComplete: false,
      needsEscalation: false,
      resolvedStepIndex: null,
      topic: null,
      material: null,
    };
  }
}

// The two tools that replace the standalone router. Both are server-
// adjudicated (route.ts): open_problem runs verifyProblemNumber +
// discovery + getOrCreateWalkthrough and returns windowed step content
// as the tool result; advance_step validates a claimed result against
// the current step's checkpoint (walkthrough.ts's tryAdvanceStep) before
// ever persisting anything. Available on both the no-walkthrough and
// active-walkthrough calls — a free-form problem reference the pre-call
// regex missed can still open a walkthrough mid-turn via open_problem.
// Takes the resolved NUMBER, not free text — server-side verification
// (verifyProblemNumber) is fundamentally number-indexed (it re-extracts
// the numbered item from real material content), so the model's actual
// job here is exactly what the old router's `problemNumber` field did:
// read however the student phrased it — spelled out, typo'd, "problem
// #5," "the third one" relative to something already active — and
// normalize it to the integer a regex can't reliably catch.
export function buildOpenProblemTool(): Record<string, unknown> {
  return {
    name: 'open_problem',
    description:
      "Call this ONLY when the student's own message itself names or clearly implies that THEY want to work on a specific numbered problem/question that isn't already active — however they phrase it, however they spell it, including relative references like \"the next one\" (resolve those relative to whichever problem is currently active) and including a clear \"yes\"/confirmation after you've just offered a matching problem in your own prior reply. Do NOT call this just because a numbered problem happens to be a good example to cite while explaining a concept — citing a homework problem as an illustrative example is fine and does not by itself mean the student wants to start working through it. But when a purely conceptual question closely matches a specific problem in the material, don't just cite it silently either — mention the match and offer to work through it, then wait for the student's own answer before calling this. If nothing in the student's own message (or their reply to your offer) asks to work on a problem, don't call this, even if one seems relevant. Only call it once per turn; if it fails, don't retry with a guess.",
    input_schema: {
      type: 'object',
      properties: {
        problem_number: {
          type: 'integer',
          description: 'The problem/question number, resolved from however the student phrased it.',
        },
      },
      required: ['problem_number'],
      additionalProperties: false,
    },
  };
}

export function buildAdvanceStepTool(): Record<string, unknown> {
  return {
    name: 'advance_step',
    description:
      "Call this once you've decided, from the student's message, that they've genuinely demonstrated the current step — a real stated result, correct or not, not a bare claim of progress. Never call it before that, and never call it speculatively or to see what happens — every call must be backed by something the student actually said or did this turn. If the student's work reaches further than one step, call this again for each additional step it demonstrates, in order, within the same turn.",
    input_schema: {
      type: 'object',
      properties: {
        claimed_result: {
          type: 'string',
          description: "Required, always — describe what the student actually said or did for the current step, as close to verbatim as practical, even for a step with no single checkable answer (e.g. summarize their reasoning or explanation in that case). Never call this tool if there is nothing real to put here.",
        },
      },
      required: ['claimed_result'],
      additionalProperties: false,
    },
  };
}

// Cached problem walkthroughs (Step 3.17) — Sonnet solves one specific
// numbered problem once; the result is cached and Haiku delivers it
// turn by turn. See src/lib/chat/walkthrough.ts for the orchestration
// and storage this feeds; this file only owns the shared schema/output
// shapes, same division of responsibility as TutorTurnOutput above.

// A step's machine-comparable expected result, where one exists — the
// server-side write path for step advancement (Phase 2's advance_step
// tool) compares a student's claimed result against this rather than
// trusting a model's self-report. 'none' is a real, explicit value for a
// genuinely open-ended/conceptual step, not an omission. value/tolerance
// are nullable rather than optional so this stays compatible with both
// providers' strict JSON schema mode (every property must be listed in
// `required`; nullable is how "not applicable" is expressed there, not
// leaving a key out).
export interface WalkthroughCheckpoint {
  kind: 'numeric' | 'expression' | 'none';
  // Numeric: a plain number as a string. Expression: a normalized
  // expression string, compared via string-normalized equality (v1 —
  // see AUDIT.md-era planning notes on Phase 2's compareCheckpoint).
  value: string | null;
  // Only meaningful for kind: 'numeric'.
  tolerance: number | null;
}

// title is the ONLY field ever shown to the delivery model for a step
// beyond the student's current one (buildWindowedContext in
// walkthrough.ts) — short and lookahead-safe by construction, never the
// actual worked content. commonQuestions starts empty on every freshly
// generated step; it's populated later, server-side, by the
// self-improving escalation path — never something the generation call
// itself is asked to produce. checkpoint is similarly always present on
// a freshly generated step (defaulted to 'none' only for rows generated
// before this field existed — see walkthrough.ts's rowToWalkthrough).
export interface WalkthroughStep {
  index: number;
  title: string;
  expression: string;
  guidance: string;
  citedLabels: string[];
  requiresAttempt: boolean;
  commonQuestions: { trigger: string; guidance: string; citedLabels: string[] }[];
  checkpoint: WalkthroughCheckpoint;
}

export interface WalkthroughGenerationOutput {
  steps: WalkthroughStep[];
}

// Structured output for the one-time precompute call. Deliberately asks
// for real explanatory guidance per step, not just citation labels — an
// earlier, more minimal citation-only design was walked back specifically
// so the delivery model rarely needs to escalate for lack of substance.
export function buildWalkthroughSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              description:
                'Short, lookahead-safe label for this step (e.g. "Apply the chain rule to the composite term") — no worked math or computed values, since this is the only field ever shown for a step the student has not reached yet.',
            },
            expression: { type: 'string', description: 'The actual computed math for this step, in this specific problem.' },
            guidance: {
              type: 'string',
              description:
                "Real explanation of why this step and how this teacher would frame it — enough substance that a much simpler model delivering this to the student rarely needs to ask for help.",
            },
            citedLabels: {
              type: 'array',
              items: { type: 'string' },
              description: 'Labels (e.g. "C1") from the given context this step draws its method/framing from. Only labels that were actually given — never invent one.',
            },
            requiresAttempt: {
              type: 'boolean',
              description:
                'True only for a real conceptual checkpoint worth pausing the student on — not every mechanical manipulation. Most steps in a multi-part computation should NOT all require a stop; overusing this makes the walkthrough tedious.',
            },
            checkpoint: {
              type: 'object',
              properties: {
                kind: {
                  type: 'string',
                  enum: ['numeric', 'expression', 'none'],
                  description:
                    "'numeric' if this step's result is a single number, 'expression' if it's a symbolic/algebraic result, 'none' only for a genuinely open-ended or conceptual step with no concrete checkable answer.",
                },
                value: {
                  type: ['string', 'null'],
                  description:
                    "The expected result as a plain string (e.g. \"12\" for numeric, \"2x*cos(x^2)\" for expression) — required whenever kind is 'numeric' or 'expression', null when kind is 'none'.",
                },
                tolerance: {
                  type: ['number', 'null'],
                  description:
                    "Allowed numeric tolerance for comparing a student's answer against value — only meaningful when kind is 'numeric', null otherwise.",
                },
              },
              required: ['kind', 'value', 'tolerance'],
              additionalProperties: false,
            },
          },
          required: ['title', 'expression', 'guidance', 'citedLabels', 'requiresAttempt', 'checkpoint'],
          additionalProperties: false,
        },
      },
    },
    required: ['steps'],
    additionalProperties: false,
  };
}

const NONE_CHECKPOINT: WalkthroughCheckpoint = { kind: 'none', value: null, tolerance: null };

function parseCheckpoint(raw: unknown): WalkthroughCheckpoint {
  if (typeof raw !== 'object' || raw === null) return NONE_CHECKPOINT;
  const c = raw as Record<string, unknown>;
  const kind = c.kind === 'numeric' || c.kind === 'expression' ? c.kind : 'none';
  if (kind === 'none') return NONE_CHECKPOINT;
  return {
    kind,
    value: typeof c.value === 'string' ? c.value : null,
    tolerance: typeof c.tolerance === 'number' ? c.tolerance : null,
  };
}

export function parseWalkthroughGenerationOutput(raw: string): WalkthroughGenerationOutput {
  try {
    const parsed = JSON.parse(raw);
    const steps = Array.isArray(parsed.steps) ? parsed.steps : [];
    return {
      steps: steps.map((s: Record<string, unknown>, index: number) => ({
        index,
        title: typeof s.title === 'string' ? s.title : `Step ${index + 1}`,
        expression: typeof s.expression === 'string' ? s.expression : '',
        guidance: typeof s.guidance === 'string' ? s.guidance : '',
        citedLabels: Array.isArray(s.citedLabels) ? s.citedLabels.filter((l): l is string => typeof l === 'string') : [],
        requiresAttempt: s.requiresAttempt === true,
        commonQuestions: [],
        checkpoint: parseCheckpoint(s.checkpoint),
      })),
    };
  } catch {
    return { steps: [] };
  }
}

// Formats retrieved context alone, no question appended — shared between
// ordinary chat's prompt (below) and escalation's supplementary RAG pull
// (src/app/api/chat/route.ts), which already conveys the student's
// question as its own turn and would otherwise repeat it.
export function buildRetrievedMaterialBlock(context: RetrievedContext): string {
  const parts: string[] = [];

  if (context.attachedMaterials.length > 0) {
    parts.push(
      `=== The student specifically selected these materials, included in full ===\n\n` +
        context.attachedMaterials.map((m) => `[${m.name}]\n${m.content}`).join('\n\n')
    );
  }

  if (context.backboneSections.length > 0) {
    parts.push(
      `=== Course material, in teaching order (most recent first) ===\n\n` +
        context.backboneSections.map((s) => formatSection('Section', s)).join('\n\n')
    );
  }

  if (context.broadSweep.length > 0) {
    parts.push(
      `=== Additional material that may be relevant (outside the usual sequence for this topic) ===\n\n` +
        context.broadSweep.map((s) => formatSection('Section', s)).join('\n\n')
    );
  }

  if (parts.length === 0) {
    parts.push('=== No matching course material was found for this question. ===');
  }

  return parts.join('\n\n');
}

export function buildUserPromptWithContext(question: string, context: RetrievedContext): string {
  return `${buildRetrievedMaterialBlock(context)}\n\n=== Student's question ===\n\n${question}`;
}

// "Notes only" mode (outline.md Phase 3 item 18) — retrieval without
// generation, for AI-skeptical students. Consumes retrieveNotesOnlyContext's
// deliberately narrower shape (src/lib/rag/retrieve.ts, Step 3.11), not
// the sequence-aware backbone walk real chat uses — quotes the result
// straight back with source labels. No model call of any kind happens
// for this path — no chatComplete, and this function itself never
// touches OpenAI.
export function buildNotesOnlyReply(context: RetrievedContext): string {
  const parts: string[] = [];

  if (context.attachedMaterials.length > 0) {
    parts.push(context.attachedMaterials.map((m) => `**${m.name}**\n\n${m.content}`).join('\n\n---\n\n'));
  }

  for (const section of context.backboneSections) {
    const dateStr = section.taughtDate ? ` (taught ${section.taughtDate})` : '';
    const chunkText = section.chunks.map((c) => `[${c.materialName}]\n${c.content}`).join('\n\n');
    parts.push(`**${section.title}${dateStr}**\n\n${chunkText}`);
  }

  for (const section of context.broadSweep) {
    const dateStr = section.taughtDate ? ` (taught ${section.taughtDate})` : '';
    const chunkText = section.chunks.map((c) => `[${c.materialName}]\n${c.content}`).join('\n\n');
    parts.push(`**${section.title}${dateStr}** — related, outside the usual sequence for this topic\n\n${chunkText}`);
  }

  if (parts.length === 0) {
    return "I couldn't find anything in your teacher's materials that matches this question.";
  }

  return parts.join('\n\n---\n\n');
}
