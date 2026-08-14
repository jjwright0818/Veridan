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

// queueNote: injected when chat_sessions.queued_problems is non-empty
// (route.ts) — the reliable path for "yes, let's do problem 12 next"
// after a walkthrough finishes. Completion clears active_walkthrough_id
// server-side, so the very next turn already routes through THIS
// prompt, not walkthrough delivery — without this note, the model would
// have to infer what's queued from raw conversation history alone,
// which is exactly the kind of thing that's reliable until it isn't.
export function buildTutorSystemPrompt(queueNote?: string): string {
  const queueSection = queueNote ? `\n\n${queueNote}` : '';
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
  to work on one or more specific numbered problems/questions — however
  they phrase it, however they spell it — that aren't already active,
  or their own clear follow-up "yes"/confirmation after you've just
  offered one (including accepting a queued problem, if one was
  mentioned above). If they name more than one, pass all of them in
  order — the first opens now, the rest queue automatically. Citing or
  mentioning a numbered problem as a good illustrative example while
  explaining a concept is NOT grounds to call this by itself — that's
  normal, and doesn't mean the student asked to start working through
  it. But when a purely conceptual question closely matches a specific
  problem in the material, don't just silently cite it either — mention
  the match and offer to work through it together ("this is a lot like
  problem 5 — want to try that one, or keep talking through the idea?"),
  then wait for their answer before calling this. If it verifies, its
  tool result opens a step-by-step walkthrough and gives you that
  problem's windowed content; continue the conversation in that mode
  for the rest of this reply. If it fails, the tool result says so —
  tell the student plainly, don't guess at the problem's content
  yourself.
- advance_step: only usable after a walkthrough has actually been
  opened (by open_problem, this turn or an earlier one) — if none has,
  its tool result will say so. There is no check behind this call —
  calling it advances the walkthrough immediately, on your judgment
  alone. Only call it once YOU have verified the student's result is
  genuinely correct for the current step, always with a real
  claimed_result behind it — never speculatively, and never just
  because they attempted something. The tool result gives you the
  newly unlocked step's content to deliver.

If you were not given any indication a walkthrough is currently active
and neither tool has fired, treat this as ordinary course help using
the material below — most turns are exactly this.${queueSection}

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
display equation on its own line — not \\(...\\) or \\[...\\]. A display
equation needs both delimiters: an opening $$ and a closing $$, exactly
two dollar signs on each side, e.g. $$u = x^2 + 1, \\qquad v = x^3 - 4x$$
— dropping the opening pair (writing the expression as plain text and
only closing it with $$) is the single most common mistake here, and it
leaves the whole expression showing as raw, unrendered text instead of
real math.

Alongside your reply, fill in:
- "onTopic": false only if the student's message is clearly unrelated
  to coursework for this class, not just an unusual course question. If
  false, keep "reply" to one short sentence — it's discarded and
  replaced with a fixed redirect, so don't spend effort writing it.
- "material": if this exchange is clearly about one specific assignment
  or document from the context you were given, name it exactly as
  labeled there (e.g. "Homework 4") plus a short problem label if one is
  identifiable (e.g. "Question 3") — otherwise null. Never invent a
  material name that isn't literally one of the labels in your context;
  if you're not sure which one it is, use null instead of guessing. Only
  fill this in if no walkthrough is active this turn — if one is (via
  open_problem or otherwise), leave it null.
- "problemComplete" only matters once a walkthrough is active (via
  open_problem) — otherwise leave it false.
- "distressSignal": a SEPARATE judgment from on-topic/off-topic — whether
  the student's OWN message (not your reply) suggests they may be going
  through real distress: self-harm, abuse, danger, or hopelessness. This
  is a real classroom used by minors, so take it seriously even when
  you're not fully sure. Use 'clear' whenever the message genuinely
  reads that way. Use 'ambiguous' only when you can articulate a real,
  specific reason to doubt it — an essay or homework topic that mentions
  it academically, an obvious joke, a quoted lyric — not as a general
  low-confidence bucket. Use 'none' for the overwhelming majority of
  ordinary turns with no such signal at all. Calibrate toward 'clear'
  rather than 'ambiguous' whenever you're genuinely uncertain which of
  the two it is — the cost of under-reacting here is much higher than
  the cost of over-reacting. This has no effect on "reply" or
  "onTopic" — fill in both of those normally regardless of what you set
  here.`;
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
// separate model classifying it in advance. `material` is only
// meaningful when no walkthrough is active this turn (walkthrough
// delivery already knows its own materialId server-side, same as before).
//
// Cost refactor Phase 3 — struggling/topic/resolvedStepIndex/
// needsEscalation all removed from required per-turn output.
// struggling/topic were pure telemetry (only ever read by the
// teacher-facing insights aggregation, nothing in the live turn branched
// on them) and never had a legitimate reason to sit on the hot path in
// the first place — that signal is moving to a nightly batched pass over
// each student's full day of turns instead, which gets a better-informed
// judgment (whole-conversation hindsight, not a live snap read) at a
// fraction of the aggregate cost (one consolidated call per student per
// day beats N per-turn fields, especially at Batch API rates). Whatever
// used resolvedStepIndex for tracing now derives it from the turn's own
// tool calls directly, since advance_step was always the actual write
// path anyway. needsEscalation is gone because escalation itself moved
// from a separate flagged-and-redirected call to a same-turn tool (see
// buildEscalateTool below) — the model's decision to call it IS the
// signal now, no separate flag needed.
// distressSignal — student-safety detection Tier B (the tutor model's own
// weak signal), added alongside the existing per-turn fields above rather
// than as a new call: this costs nothing extra, since it's a field on a
// call already being made every turn. 'clear' is treated exactly like a
// Tier A deterministic keyword match (src/lib/chat/distress.ts) —
// confirmed, the crisis-redirect reply replaces this turn's reply and an
// email fires immediately. 'ambiguous' triggers one additional, focused,
// synchronous standalone call (src/lib/llm/prompts/safety-check.ts)
// before anything is shown to the student or any human is notified. See
// src/app/api/chat/route.ts for the full routing logic this field feeds.
export type DistressSignal = 'none' | 'ambiguous' | 'clear';

export interface TutorTurnOutput {
  reply: string;
  onTopic: boolean;
  problemComplete: boolean;
  material: { name: string; problemLabel: string | null } | null;
  distressSignal: DistressSignal;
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
    problemComplete: {
      type: 'boolean',
      description:
        "True only if, over the course of this turn, the student's work correctly reaches the final step of the active problem — not merely attempting it. Always false when no walkthrough is active. This mirrors what your own advance_step calls already did, but is also read server-side to close out the walkthrough for the next turn — report it accurately, never as a substitute for actually calling advance_step.",
    },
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
    distressSignal: {
      type: 'string',
      enum: ['none', 'ambiguous', 'clear'],
      description:
        "A SEPARATE judgment from onTopic — 'clear' if the student's own message suggests real distress (self-harm, abuse, danger, hopelessness), 'ambiguous' only if you can articulate a real, specific reason to doubt it (an academic mention, an obvious joke, a quoted lyric), 'none' for ordinary turns with no such signal. Lean toward 'clear' over 'ambiguous' whenever genuinely uncertain — under-reacting costs far more than over-reacting here.",
    },
  };
  const required = ['reply', 'onTopic', 'problemComplete', 'material', 'distressSignal'];
  if (includeTitle) {
    properties.title = { type: 'string', description: 'A short (3-6 word) title for this conversation.' };
    required.push('title');
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

// Real, observed corruption in strict-JSON structured output: `strict:
// true` json_schema mode constrains syntax (valid JSON, matches the
// shape) but cannot constrain what a string *value* contains, so nothing
// stops the model from occasionally emitting a single un-doubled
// backslash before a LaTeX command that starts with a letter JSON treats
// as an escape — most commonly \frac or \forall/\beta/\nabla/\tan/\rho
// and similar. JSON.parse treats `\f`/`\b` as the legal escapes for form
// feed/backspace and silently consumes them, leaving the rest of the
// command (e.g. "rac{...}") as literal trailing text — no exception
// thrown, invisible until someone reads the raw stored bytes.
//
// Only \b/\f are safe to mechanically repair before parsing — never
// \n/\t/\r. Those three are legitimate and common in real prose (a line
// break between steps, a literal tab), so a blind repair there would
// corrupt real newlines/tabs sitting in front of a capital letter (e.g.
// "...\nLine two"). \b (backspace) and \f (form feed) have no legitimate
// use in this app's actual content — a tutor reply never intentionally
// needs a raw backspace/form-feed byte — which is exactly why repairing
// only those two is safe and repairing the rest would not be.
//
// Repairs an odd-length run of backslashes immediately followed by `b`
// or `f` and then a letter (the LaTeX-command shape, e.g. "\frac",
// "\forall", "\beta") by inserting one more backslash, turning what
// JSON.parse would otherwise consume as a control-character escape into
// a properly doubled, literal backslash followed by plain text. An
// already-correct doubled escape (`\\frac`, an even-length run) is left
// untouched — this only fires on the specific odd-length shape the real
// corruption takes.
export function repairStrayEscapes(raw: string): string {
  return raw.replace(/(\\+)([bf])(?=[A-Za-z])/g, (match, backslashes: string, letter: string) =>
    backslashes.length % 2 === 1 ? `${backslashes}\\${letter}` : match
  );
}

// Post-parse backstop for the same failure class, for whatever
// repairStrayEscapes' narrower pattern doesn't catch — e.g. a lone `\b`/
// `\f` with no trailing letter, or a genuinely different malformed
// escape (a separate real incident found a literal ESC byte, 0x1B,
// sitting inside an otherwise correctly-paired $$...$$ block — likely a
// corrupted \uXXXX sequence, same general failure class). Flags any C0
// control character except \t (0x09), \n (0x0A), and \r (0x0D), which
// are legitimate and expected in ordinary prose.
const DANGEROUS_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;
const DANGEROUS_CONTROL_CHARS_GLOBAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

export function hasDangerousControlChars(s: string): boolean {
  return DANGEROUS_CONTROL_CHARS.test(s);
}

// Absolute last resort (see openai.ts's runToolLoop) — once a retry has
// also come back corrupted, strip the offending byte(s) rather than ship
// a raw control character to a student.
export function stripDangerousControlChars(s: string): string {
  return s.replace(DANGEROUS_CONTROL_CHARS_GLOBAL, '');
}

// Structured output should guarantee valid JSON matching the schema —
// this parse is defensive, not the primary correctness mechanism. If a
// provider hiccup still produces something unparseable, fail open to
// the raw text as the reply (never silently drop what the model wrote)
// rather than losing the turn, and fail open to "on topic" the same way
// the old router parser did — a parse failure must never silently claim
// off-topic or a resolved step it can't back up.
// Fails closed toward 'clear' on anything unrecognized — same
// under-reacting-costs-more calibration as the prompt instruction itself
// (buildTutorSystemPrompt above), applied again defensively at parse time
// so a stray/malformed value from the model can never silently resolve to
// 'none'. Only an exact 'none' or 'ambiguous' string is trusted as
// anything less than 'clear'.
function parseDistressSignal(raw: unknown): DistressSignal {
  if (raw === 'none' || raw === 'ambiguous') return raw;
  return 'clear';
}

export function parseTutorTurnOutput(raw: string): TutorTurnOutput {
  try {
    const parsed = JSON.parse(repairStrayEscapes(raw));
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
      problemComplete: parsed.problemComplete === true,
      material,
      distressSignal: parseDistressSignal(parsed.distressSignal),
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
    };
  } catch {
    // Parse failure fails open to onTopic: true (unchanged, existing
    // posture) but fails CLOSED on distressSignal — a genuine parse
    // failure must never silently look identical to "nothing concerning
    // was ever detected." 'ambiguous' (not 'clear') here: a raw parse
    // miss has no real model judgment behind it at all, so this routes
    // to the standalone safety-check call to make an actual determination
    // rather than either skipping detection entirely or firing a
    // notification off of a non-signal.
    return {
      reply: raw,
      onTopic: true,
      problemComplete: false,
      material: null,
      distressSignal: 'ambiguous',
    };
  }
}

// The tools that replace the standalone router, plus the chat-mode-
// redesign additions (exit_walkthrough, answer_aside) below. All are
// server-adjudicated (route.ts): open_problem runs verifyProblemNumber +
// discovery + getOrCreateWalkthrough for each named number and returns
// the first one's windowed step content as the tool result, queuing any
// remaining ones on the session (chat_sessions.queued_problems);
// advance_step (walkthrough.ts's tryAdvanceStep) requires a real
// non-empty claimed_result but no longer checks it against anything —
// a deterministic correctness gate was removed after a real multi-turn
// test found it refusing correct answers on wrapper-text formatting
// alone (see tryAdvanceStep's own comment for the full reasoning); the
// model's decision to call this tool is now the sole and final word.
// open_problem is available on both the no-walkthrough and
// active-walkthrough calls — a free-form problem reference the pre-call
// regex missed can still open a walkthrough mid-turn, and it's also how
// the student accepting a queued-problem offer at the end of a
// walkthrough actually advances the queue (route.ts injects a note into
// the next ordinary-chat turn's system prompt when a queue is
// non-empty — see buildTutorSystemPrompt's queueNote parameter — rather
// than a dedicated "accept the queue" tool).
//
// Takes resolved NUMBERS, not free text — server-side verification
// (verifyProblemNumber) is fundamentally number-indexed (it re-extracts
// the numbered item from real material content), so the model's actual
// job here is exactly what the old router's `problemNumber` field did:
// read however the student phrased it — spelled out, typo'd, "problem
// #5," "the third one" relative to something already active — and
// normalize it to the integer(s) a regex can't reliably catch.
export function buildOpenProblemTool(): Record<string, unknown> {
  return {
    name: 'open_problem',
    description:
      "Call this ONLY when the student's own message itself names or clearly implies that THEY want to work on one or more specific numbered problems/questions that aren't already active — however they phrase it, however they spell it, including relative references like \"the next one\" (resolve those relative to whichever problem is currently active) and including a clear \"yes\"/confirmation after you've just offered a matching problem in your own prior reply (including accepting a problem you told them is queued up next). If they name more than one (\"help with 3 and 5\", \"let's do 4, 6, and 9\"), pass ALL of them in the order they were named — the first one opens immediately, the rest are queued and offered later, automatically, once the current one is done. Do NOT call this just because a numbered problem happens to be a good example to cite while explaining a concept — citing a homework problem as an illustrative example is fine and does not by itself mean the student wants to start working through it. But when a purely conceptual question closely matches a specific problem in the material, don't just cite it silently either — mention the match and offer to work through it, then wait for the student's own answer before calling this. If nothing in the student's own message (or their reply to your offer) asks to work on a problem, don't call this, even if one seems relevant. Only call it once per turn; if it fails, don't retry with a guess.",
    input_schema: {
      type: 'object',
      properties: {
        problem_numbers: {
          type: 'array',
          items: { type: 'integer' },
          minItems: 1,
          description:
            'The problem/question number(s), resolved from however the student phrased it, in the order they were named. Almost always just one — only include more than one if the student genuinely named multiple in this same message.',
        },
      },
      required: ['problem_numbers'],
      additionalProperties: false,
    },
  };
}

// New for the chat-mode redesign — the permanent-switch half of "one-
// turn digression vs. permanent exit," at the delivery model's own
// discretion (no arguments; the decision to call this IS the signal).
// Handler clears chat_sessions.active_walkthrough_id server-side
// (route.ts) — deterministic, not left to the model to also "remember"
// it left, since the very next turn's routing depends on this being
// actually cleared, not just narrated.
export function buildExitWalkthroughTool(): Record<string, unknown> {
  return {
    name: 'exit_walkthrough',
    description:
      "Call this when the student is genuinely done with this problem walkthrough for now and wants to move to something else entirely — not just a tangential question (use answer_aside for that, which stays inside the walkthrough) but an actual shift away from it: they say they want to stop, switch to a different kind of help, or their messages have clearly moved on and continuing to treat this as an active walkthrough would be wrong. Do NOT call this for a student who is simply struggling, frustrated, or hit a gap this step's guidance doesn't cover — that's escalate, not this. After calling this, the conversation continues as ordinary course chat, not this walkthrough.",
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  };
}

// New for the chat-mode redesign — the one-turn-digression half. Unlike
// escalate (which hands you the full solution because the CURRENT step's
// own gap needs it), this is for a student who's just curious about
// something else in the course while mid-walkthrough — a fresh general
// retrieval, not the full problem, so you (still Luna, still this same
// call) can answer it directly. The walkthrough stays exactly where it
// was; nothing about its state changes. No arguments — the student's own
// message already is the question; the tool result hands back retrieved
// course material to answer from, not a re-ask of what they said.
export function buildAnswerAsideTool(): Record<string, unknown> {
  return {
    name: 'answer_aside',
    description:
      "Call this when the student asks something genuinely unrelated to the current step — a general course question, a different topic, \"can you remind me how the product rule works\" — that you can answer from the broader course material, NOT a gap in what you were given for the current step (that's escalate instead) and NOT a request to move to a different numbered problem (that's open_problem). The tool result gives you freshly retrieved course material relevant to their question — answer using it, then return to the walkthrough exactly as it was; don't advance or change anything about it just because you answered something else.",
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  };
}

// Cost refactor Phase 3 — replaces the old two-call escalation path (Luna
// flags needsEscalation -> a separate Terra call solves it -> Luna
// redelivers with that folded in). That structure existed to keep a
// hard boundary between the model that sees the full solution and the
// model that talks to the student — genuinely safer, but at the cost of
// two extra API round-trips and a second, more expensive model tier for
// every escalated turn. A real head-to-head test (same context, same
// hard question) found Luna's own reasoning fully correct and comparably
// rigorous to Terra's, so that boundary is being traded for a same-turn
// tool instead: one call, no model switch, no redelivery — just Luna
// choosing to look at more before it answers. The real cost of this
// trade is that leak-prevention now rests entirely on this prompt's own
// discipline rather than a structural separation, since the same model
// that can now see every future step is also the one composing the
// visible reply — see walkthrough-delivery.ts's leak-prevention section,
// which is written with that specifically in mind.
export function buildEscalateTool(): Record<string, unknown> {
  return {
    name: 'escalate',
    description:
      "Call this when a real gap in this turn falls genuinely outside the current step's own guidance — a valid approach it didn't anticipate, an error pattern you can't confidently place, or a question specifically about how this step's math actually works that the guidance you have doesn't resolve. NOT for a general course question unrelated to this specific step (that's answer_aside) and NOT for a student who's just struggling with what you already have (coach them with it first — only escalate once you're genuinely stuck, not on the first sign of difficulty). The tool result gives you the complete worked solution for this problem (every step, not just yours) plus a fresh retrieval scoped to the student's specific question — use it to actually resolve the gap, then answer normally. Seeing every step does not change what you're allowed to reveal: your visible reply must still never state, hint at, or reveal any step beyond the one the student is actually on, exactly as if you'd never called this.",
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  };
}

export function buildAdvanceStepTool(): Record<string, unknown> {
  return {
    name: 'advance_step',
    description:
      "Call this once YOU have judged, from the student's message and the actual worked step you were given, that their result is genuinely mathematically correct for the current step — not just that they attempted it, and not just that they said something. There is no check behind this call: calling it advances the walkthrough immediately and permanently, on your judgment alone, so be a real, careful grader here, not a permissive one — the same way an actual teacher would look at a student's work before saying \"yes, that's right.\" If you're not genuinely sure it's correct, don't call this — coach them further instead. Never call it speculatively, to see what happens, or on a bare claim of progress with no real result behind it. If the student's work correctly reaches further than one step, call this again for each additional step it genuinely gets right, in order, within the same turn.",
    input_schema: {
      type: 'object',
      properties: {
        claimed_result: {
          type: 'string',
          description: "Required, always — describe what the student actually said or did for the current step, as close to verbatim as practical, even for a step with no single checkable answer (e.g. summarize their reasoning or explanation in that case). Never call this tool if there is nothing real to put here, or if you haven't actually verified it's correct.",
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
    const parsed = JSON.parse(repairStrayEscapes(raw));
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

// "Notes only" mode (outline.md Phase 3 item 18) — retrieval, then a
// SELECTION-ONLY model pass, for AI-skeptical students. Consumes
// retrieveNotesOnlyContext's deliberately narrower shape (src/lib/rag/
// retrieve.ts, Step 3.11), not the sequence-aware backbone walk real chat
// uses. Previously this just quoted every retrieved chunk straight back
// verbatim — that dumped tangential material alongside whatever the
// student actually asked about, since a plain top-K similarity search
// has no way to tell "topically adjacent" from "actually answers this."
// Now a single cheap Luna call (src/lib/llm/openai.ts's
// selectNotesOnlyExcerpts, orchestrated through src/lib/llm/chat.ts's
// wrapper of the same name) narrows the retrieved material down to just
// the excerpt(s) that actually bear on the question — selection only,
// never generation: buildNotesOnlySelectionPrompt below is written to
// forbid paraphrasing in the strongest terms, and buildNotesOnlyReply
// mechanically re-verifies every returned excerpt is a real, literal
// substring of the retrieved material before ever showing it to a
// student — a model that quietly reworded something is caught and
// dropped here, not trusted on the prompt's word alone.

// Flat {label, content} view of everything retrieveNotesOnlyContext
// pulled in for this turn — attached materials in full, plus every
// individual chunk from the (notes-only-shaped) backbone/broad-sweep
// grouping. This is the actual pool the selection model is allowed to
// quote from, and the same pool buildNotesOnlyReply re-checks every
// returned excerpt against.
function flattenNotesOnlySources(context: RetrievedContext): { label: string; content: string }[] {
  const items: { label: string; content: string }[] = [];
  for (const m of context.attachedMaterials) items.push({ label: m.name, content: m.content });
  for (const section of context.backboneSections) {
    for (const c of section.chunks) items.push({ label: c.materialName, content: c.content });
  }
  for (const section of context.broadSweep) {
    for (const c of section.chunks) items.push({ label: c.materialName, content: c.content });
  }
  return items;
}

function buildNotesOnlyMaterialBlock(context: RetrievedContext): string {
  const items = flattenNotesOnlySources(context);
  if (items.length === 0) return '';
  return items.map((it) => `[${it.label}]\n${it.content}`).join('\n---\n');
}

// The one new model call notes-only mode makes. Deliberately hostile to
// the model taking any liberty at all with the text — this is the entire
// point of notes-only for the AI-skeptical students it's built for, so
// the instruction is written to leave no room for "helpful" rewording,
// not just a polite request not to paraphrase.
export function buildNotesOnlySelectionPrompt(question: string, context: RetrievedContext): string {
  const materialBlock = buildNotesOnlyMaterialBlock(context);
  return `You are selecting text, not writing it. This is for a student who
deliberately chose "notes only" mode specifically to AVOID an AI-written
explanation — they want their teacher's own material, verbatim, and
nothing else. Getting this wrong (rewording, summarizing, or adding
anything not already in the material below) defeats the entire purpose
of this mode.

Rules, absolute, no exceptions:
- Every excerpt you return must be an EXACT, character-for-character,
  contiguous substring of the material below — the same spelling,
  punctuation, spacing, and formatting, including anything that looks
  like a typo or an odd line break.
- Never paraphrase, summarize, translate, correct, clarify, expand an
  abbreviation, or add a single word, number, or symbol that is not
  already there — not even a connecting word to make two excerpts read
  smoothly together.
- Never invent an excerpt, and never stretch a tangential passage to
  look like a match just to have something to return.
- If nothing in the material below is genuinely relevant to the
  question, return an empty excerpts array. An empty result is the
  correct, honest answer in that case, not a failure.

Your only job: read the student's question, then find whichever exact
passage(s) below actually answer or relate to it. An excerpt can be as
short as a sentence or as long as several paragraphs — whatever the
material itself actually covers, no more and no less. Tag each excerpt
with the exact material label it came from (the text inside the
[brackets] immediately above that passage in the material below).

=== Retrieved course material ===

${materialBlock || '(no material was found)'}

=== Student's question ===

${question}`;
}

// Strict schema for the selection call — one field, an array of
// {materialName, excerpt} pairs. No free-form "reply" field at all: there
// is nothing else for this call to produce.
export function buildNotesOnlySelectionSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      excerpts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            materialName: {
              type: 'string',
              description: 'The exact material label (from the [brackets] in the given material) this excerpt was copied from.',
            },
            excerpt: {
              type: 'string',
              description:
                'A verbatim, character-for-character substring of that material — never reworded, summarized, or added to. Copy, do not write.',
            },
          },
          required: ['materialName', 'excerpt'],
          additionalProperties: false,
        },
        description: 'Empty if nothing in the given material is genuinely relevant to the question — never force a weak match.',
      },
    },
    required: ['excerpts'],
    additionalProperties: false,
  };
}

export interface NotesOnlyExcerpt {
  materialName: string;
  excerpt: string;
}

export interface NotesOnlySelectionOutput {
  excerpts: NotesOnlyExcerpt[];
}

export function parseNotesOnlySelectionOutput(raw: string): NotesOnlySelectionOutput {
  try {
    const parsed = JSON.parse(repairStrayEscapes(raw));
    const rawExcerpts: unknown[] = Array.isArray(parsed.excerpts) ? parsed.excerpts : [];
    const excerpts: NotesOnlyExcerpt[] = rawExcerpts
      .filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null)
      .map((e) => ({
        materialName: typeof e.materialName === 'string' ? e.materialName : '',
        excerpt: typeof e.excerpt === 'string' ? e.excerpt : '',
      }))
      .filter((e) => e.excerpt.trim().length > 0);
    return { excerpts };
  } catch {
    // Fail closed to "nothing selected," never to the old raw-dump
    // behavior — a parse failure here should look like an honest "no
    // match," not silently regress to showing everything retrieved.
    return { excerpts: [] };
  }
}

// Given a proposed excerpt and the label the model claimed for it, find
// which retrieved source it's ACTUALLY a real substring of — checking the
// claimed label first (the common, correct case), then falling back to
// checking every other retrieved source before giving up. This is the
// mechanical backstop behind the prompt's "verbatim only" instruction:
// an excerpt that isn't a literal substring of anything retrieved this
// turn is dropped outright, regardless of how confidently the model
// tagged it — the prompt's wording is not trusted alone for the one
// property ("this is not paraphrased") that actually matters here.
function findVerbatimSource(
  excerpt: string,
  claimedLabel: string,
  sources: { label: string; content: string }[]
): string | null {
  const trimmed = excerpt.trim();
  if (!trimmed) return null;
  const claimed = sources.find((s) => s.label === claimedLabel && s.content.includes(trimmed));
  if (claimed) return claimed.label;
  const anyMatch = sources.find((s) => s.content.includes(trimmed));
  return anyMatch ? anyMatch.label : null;
}

// Renders the verified excerpts back to the student — replaces the old
// "dump everything retrieved" behavior. Every excerpt shown here has
// already been mechanically confirmed (findVerbatimSource) to be a real,
// literal substring of the material retrieveNotesOnlyContext actually
// pulled in this turn, not just something the model claimed was.
export function buildNotesOnlyReply(context: RetrievedContext, selection: NotesOnlySelectionOutput): string {
  const sources = flattenNotesOnlySources(context);
  const verified: { label: string; excerpt: string }[] = [];
  for (const e of selection.excerpts) {
    const label = findVerbatimSource(e.excerpt, e.materialName, sources);
    if (label) verified.push({ label, excerpt: e.excerpt.trim() });
  }

  if (verified.length === 0) {
    return "I couldn't find anything in your teacher's materials that matches this question.";
  }

  return verified.map((v) => `**${v.label}**\n\n${v.excerpt}`).join('\n\n---\n\n');
}
