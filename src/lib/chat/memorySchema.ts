import { repairStrayEscapes } from '@/lib/rag/prompt';

// Structured-output schema + parser for the nightly student-memory
// consolidation batch call (src/lib/chat/memory.ts /
// src/lib/llm/prompts/consolidate-memory.ts). Deliberately its own
// module rather than folded into src/lib/rag/prompt.ts — this call never
// touches RAG/retrieval, it's a pure text-in/json-out summarization over
// a day's chat transcript, so rag/prompt.ts is a weaker fit than a
// dedicated chat/ module alongside history.ts/insights.ts/walkthrough.ts.
//
// Mirrors the shape documented in supabase/migrations/0016_student_memory.sql's
// header comment exactly — that comment and this type must be kept in
// sync by hand (jsonb has no schema of its own to enforce it).
export interface StudentStruggle {
  topic: string;
  severity: 'mild' | 'moderate' | 'severe';
  confidence: 'low' | 'medium' | 'high';
  trend: 'new' | 'persisting' | 'improving';
  firstObserved: string; // YYYY-MM-DD
  lastObserved: string; // YYYY-MM-DD
  evidenceNote: string;
  materialId: string | null;
  problemLabel: string | null;
}

export interface StudentMemoryOutput {
  struggles: StudentStruggle[];
  teacherSummary: string;
  // Nightly student-safety backstop (src/lib/chat/distress.ts's 'nightly'
  // source) — same spirit as the real-time Tier B distressSignal field
  // (src/lib/rag/prompt.ts) but evaluated from the FULL day's transcript
  // rather than one message, and deliberately binary (not a 3-way
  // none/ambiguous/clear split): there is no live standalone follow-up
  // call to hand an "ambiguous" read off to here the way the real-time
  // path has (src/lib/llm/prompts/safety-check.ts) — this stays ONE call,
  // not two, per the design. This is purely a backstop for context that
  // only shows up across a whole day and never tripped any single-message
  // signal at all; it does NOT corroborate a real-time ambiguous flag
  // (the real-time standalone call already does that, same turn).
  distressFlag: boolean;
  // Empty when distressFlag is false. A short, specific note on what in
  // the day's transcript prompted the flag — never a full transcript
  // dump, same posture as evidenceNote above.
  distressReasoning: string;
}

// Cap enforced both in the prompt instructions (consolidate-memory.ts)
// and defensively here at parse time — a model that ignores the
// instruction shouldn't be able to grow this column without bound.
export const MAX_STRUGGLES = 8;

export function buildStudentMemorySchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      struggles: {
        type: 'array',
        description: `The REVISED, MERGED set of this student's live struggles after today — not the old list with today appended. At most ${MAX_STRUGGLES} entries.`,
        items: {
          type: 'object',
          properties: {
            topic: { type: 'string', description: 'Short, specific topic name (e.g. "quotient rule differentiation"), not a vague subject area.' },
            severity: { type: 'string', enum: ['mild', 'moderate', 'severe'] },
            confidence: { type: 'string', enum: ['low', 'medium', 'high'], description: 'How confident you are this is a real, ongoing struggle rather than a one-off slip.' },
            trend: {
              type: 'string',
              enum: ['new', 'persisting', 'improving'],
              description: '"new" if first observed today, "persisting" if unchanged from the prior record, "improving" if today shows partial but not complete progress (not yet resolved enough to drop).',
            },
            firstObserved: { type: 'string', description: 'YYYY-MM-DD this struggle was first observed — carried over unchanged from the prior record when this entry already existed.' },
            lastObserved: { type: 'string', description: 'YYYY-MM-DD this struggle was last actually evidenced — today\'s date if today\'s transcript supports it, otherwise carried over unchanged.' },
            evidenceNote: { type: 'string', description: 'Short, specific note on the actual evidence (e.g. "dropped the negative sign differentiating 1/x twice").' },
            materialId: { type: ['string', 'null'], description: 'The material id this struggle is tied to, if the evidence is specific to one — null otherwise.' },
            problemLabel: { type: ['string', 'null'], description: 'The problem label (e.g. "Problem 5") this struggle is tied to, if specific to one — null otherwise.' },
          },
          required: ['topic', 'severity', 'confidence', 'trend', 'firstObserved', 'lastObserved', 'evidenceNote', 'materialId', 'problemLabel'],
          additionalProperties: false,
        },
      },
      teacherSummary: {
        type: 'string',
        description: 'One or two plain-English sentences a teacher could read at a glance — empty string if there is nothing worth flagging.',
      },
      distressFlag: {
        type: 'boolean',
        description:
          "True only if today's FULL transcript, taken as a whole, shows genuine concerning distress (self-harm, abuse, danger, hopelessness) — this is a backstop for a pattern that only shows up across the whole day (e.g. escalating hopelessness spread across several separate messages, each individually unremarkable), not a re-check of anything a single message already would have flagged on its own. Lean toward true whenever genuinely uncertain — the cost of missing a real signal is much higher than a false alarm.",
      },
      distressReasoning: {
        type: 'string',
        description: "Short, specific note on what in today's transcript prompted the flag — empty string when distressFlag is false.",
      },
    },
    required: ['struggles', 'teacherSummary', 'distressFlag', 'distressReasoning'],
    additionalProperties: false,
  };
}

function parseSeverity(raw: unknown): StudentStruggle['severity'] {
  return raw === 'mild' || raw === 'moderate' || raw === 'severe' ? raw : 'mild';
}

function parseConfidence(raw: unknown): StudentStruggle['confidence'] {
  return raw === 'low' || raw === 'medium' || raw === 'high' ? raw : 'low';
}

function parseTrend(raw: unknown): StudentStruggle['trend'] {
  return raw === 'new' || raw === 'persisting' || raw === 'improving' ? raw : 'new';
}

// Defensive parse, same posture as every other structured-output parser
// in this codebase post-LaTeX/JSON-corruption-fix — repairStrayEscapes
// before JSON.parse, fail open to an empty/safe result on a genuine
// parse miss rather than throwing the whole nightly job away over one
// student's malformed output.
export function parseStudentMemoryOutput(raw: string): StudentMemoryOutput {
  try {
    const parsed = JSON.parse(repairStrayEscapes(raw));
    const struggles = Array.isArray(parsed.struggles) ? parsed.struggles : [];
    return {
      struggles: struggles.slice(0, MAX_STRUGGLES).map((s: Record<string, unknown>) => ({
        topic: typeof s.topic === 'string' ? s.topic : 'unspecified',
        severity: parseSeverity(s.severity),
        confidence: parseConfidence(s.confidence),
        trend: parseTrend(s.trend),
        firstObserved: typeof s.firstObserved === 'string' ? s.firstObserved : '',
        lastObserved: typeof s.lastObserved === 'string' ? s.lastObserved : '',
        evidenceNote: typeof s.evidenceNote === 'string' ? s.evidenceNote : '',
        materialId: typeof s.materialId === 'string' ? s.materialId : null,
        problemLabel: typeof s.problemLabel === 'string' ? s.problemLabel : null,
      })),
      teacherSummary: typeof parsed.teacherSummary === 'string' ? parsed.teacherSummary : '',
      // Defaults to false (not fail-closed-toward-true the way the
      // real-time safety-check parser is) — a total parse failure here is
      // an operational hiccup on the whole batch response, not a real
      // model judgment about distress; the real-time Tier A/B layers are
      // this feature's actual primary safety net, this nightly field is
      // explicitly a backstop on top of them, so a malformed batch row
      // fails toward "nothing new to report" rather than manufacturing an
      // alert with no real signal behind it.
      distressFlag: parsed.distressFlag === true,
      distressReasoning: typeof parsed.distressReasoning === 'string' ? parsed.distressReasoning : '',
    };
  } catch {
    return { struggles: [], teacherSummary: '', distressFlag: false, distressReasoning: '' };
  }
}
