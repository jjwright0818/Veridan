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
similar) — never blur the two together. If specific problems were
asked for and you don't have them in front of you, say so plainly
rather than fabricating something plausible-looking.

If the provided material doesn't actually cover what's being asked, say
so plainly rather than inventing something that sounds plausible.

Format math with dollar signs — $...$ for inline, $$...$$ for a
display equation on its own line — not \\(...\\) or \\[...\\].

Alongside your reply, you're also tagging this exchange for the
teacher's own benefit (they'll never see the raw tags, just an
aggregated "recurring struggles" view later) — fill in:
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
  if you're not sure which one it is, use null instead of guessing.`;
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

// Shared response schema (Anthropic output_config.format / OpenAI
// text.format both consume plain JSON Schema) — one definition, both
// providers, so the shape can't drift between them. `title` is only
// requested on the first turn of a new session (see chat.ts), since a
// conversation title essentially never changes after that.
export function buildResponseSchema(includeTitle: boolean): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    reply: { type: 'string', description: "The tutor's reply to the student, in markdown." },
    topic: { type: ['string', 'null'], description: 'Short general concept name, or null.' },
    struggling: { type: 'boolean', description: 'True only if the student shows real difficulty.' },
    material: {
      type: ['object', 'null'],
      properties: {
        name: { type: 'string', description: 'Must exactly match a material label from the given context.' },
        problemLabel: { type: ['string', 'null'] },
      },
      required: ['name', 'problemLabel'],
      additionalProperties: false,
    },
  };
  const required = ['reply', 'topic', 'struggling', 'material'];
  if (includeTitle) {
    properties.title = { type: 'string', description: 'A short (3-6 word) title for this conversation.' };
    required.push('title');
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

export interface ChatModelOutput {
  reply: string;
  topic: string | null;
  struggling: boolean;
  material: { name: string; problemLabel: string | null } | null;
  title?: string;
}

// Structured output should guarantee valid JSON matching the schema —
// this parse is defensive, not the primary correctness mechanism. If a
// provider hiccup still produces something unparseable, fail open to
// the raw text as the reply (never silently drop what the model wrote)
// rather than losing the turn. Metadata (topic/struggling/material) is
// lost for that one turn, which is an acceptable tradeoff.
export function parseChatModelOutput(raw: string): ChatModelOutput {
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
      topic: typeof parsed.topic === 'string' ? parsed.topic : null,
      struggling: parsed.struggling === true,
      material,
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
    };
  } catch {
    return { reply: raw, topic: null, struggling: false, material: null };
  }
}

// Cached problem walkthroughs (Step 3.17) — a strong model (Sonnet 5 /
// Terra) solves one specific numbered problem once; the result is cached
// and a cheap model (Haiku 4.5 / Luna) delivers it turn by turn. See
// src/lib/chat/walkthrough.ts for the orchestration and storage this
// feeds; this file only owns the shared schema/output shapes, same
// division of responsibility as ChatModelOutput above.

// title is the ONLY field ever shown to the delivery model for a step
// beyond the student's current one (buildWindowedContext in
// walkthrough.ts) — short and lookahead-safe by construction, never the
// actual worked content. commonQuestions starts empty on every freshly
// generated step; it's populated later, server-side, by the
// self-improving escalation path — never something the generation call
// itself is asked to produce.
export interface WalkthroughStep {
  index: number;
  title: string;
  expression: string;
  guidance: string;
  citedLabels: string[];
  requiresAttempt: boolean;
  commonQuestions: { trigger: string; guidance: string; citedLabels: string[] }[];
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
          },
          required: ['title', 'expression', 'guidance', 'citedLabels', 'requiresAttempt'],
          additionalProperties: false,
        },
      },
    },
    required: ['steps'],
    additionalProperties: false,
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
      })),
    };
  } catch {
    return { steps: [] };
  }
}

export interface WalkthroughTurnOutput {
  reply: string;
  onTrack: boolean;
  studentAttempted: boolean;
  topic: string | null;
  struggling: boolean;
  title?: string;
}

// Structured output for a per-turn delivery call (Haiku / Luna). Unlike
// buildResponseSchema, this never asks the model to self-report which
// material/problem this is about — that's already known from the active
// walkthrough, not something to re-derive per turn. onTrack/
// studentAttempted are deliberately booleans, not a numeric confidence
// score — small models self-report a category far more reliably than a
// calibrated float, and a simple server-side branch on a boolean is all
// either signal is used for anyway. `title` mirrors buildResponseSchema's
// includeTitle — a walkthrough question can be the very first turn of a
// brand new session too, and that session still needs a title.
export function buildWalkthroughTurnSchema(includeTitle: boolean): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    reply: { type: 'string', description: "The tutor's reply to the student, in markdown." },
    onTrack: {
      type: 'boolean',
      description:
        "False only if this turn is genuinely outside what you've been given for the current step — a real side question or an error pattern the given guidance doesn't cover. Most turns are true.",
    },
    studentAttempted: {
      type: 'boolean',
      description: 'True if the student gave the correct answer OR a genuine attempt at the current step — false for "just tell me" or a non-attempt.',
    },
    topic: { type: ['string', 'null'], description: 'Short general concept name, or null.' },
    struggling: { type: 'boolean', description: 'True only if the student shows real difficulty.' },
  };
  const required = ['reply', 'onTrack', 'studentAttempted', 'topic', 'struggling'];
  if (includeTitle) {
    properties.title = { type: 'string', description: 'A short (3-6 word) title for this conversation.' };
    required.push('title');
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

export function parseWalkthroughTurnOutput(raw: string): WalkthroughTurnOutput {
  try {
    const parsed = JSON.parse(raw);
    return {
      reply: typeof parsed.reply === 'string' ? parsed.reply : raw,
      onTrack: parsed.onTrack !== false,
      studentAttempted: parsed.studentAttempted === true,
      topic: typeof parsed.topic === 'string' ? parsed.topic : null,
      struggling: parsed.struggling === true,
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
    };
  } catch {
    return { reply: raw, onTrack: false, studentAttempted: false, topic: null, struggling: false };
  }
}

export function buildUserPromptWithContext(question: string, context: RetrievedContext): string {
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

  parts.push(`=== Student's question ===\n\n${question}`);

  return parts.join('\n\n');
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
