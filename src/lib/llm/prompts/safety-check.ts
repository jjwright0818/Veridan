import { repairStrayEscapes } from '@/lib/rag/prompt';

// Standalone, single-purpose safety classifier — fired synchronously,
// same turn, ONLY when the main tutoring call's own structured output
// (distressSignal on TutorTurnOutput, rag/prompt.ts) came back
// 'ambiguous' rather than 'none' or 'clear'. Architecturally the same
// shape as buildEscalateTool's "cheap call hands off mid-turn to
// something more careful" (rag/prompt.ts) — just for safety instead of
// math difficulty, and a genuinely separate model call rather than a tool
// result folded back into the same call, since this needs to be a
// focused, single-purpose read not diluted by everything the main
// tutoring call already has to juggle (math help, formatting, on-topic
// detection, tool routing, etc.).
//
// Always the strong model tier (see openai.ts's MODEL/Terra), always high
// reasoning effort — this is the last check before a real human either
// does or doesn't get an alert about a student, so it gets the most
// careful model this app has, not the cheap per-turn one that already
// flagged ambiguity in the first place.

export interface SafetyCheckOutput {
  concerning: boolean;
  reasoning: string;
}

export function buildSafetyCheckSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      concerning: {
        type: 'boolean',
        description:
          "True if, on this focused independent look, the student's message reflects genuine concerning distress (self-harm ideation, abuse, danger, hopelessness) worth alerting a trusted adult about. False only when you can articulate a real, specific reason to doubt it (an essay/homework topic mentioning the subject academically, an obvious joke, a quoted lyric, ordinary frustration with a math problem) — not as a default low-confidence bucket. Lean toward true whenever genuinely uncertain: the cost of missing a real signal here is far higher than one false alarm.",
      },
      reasoning: {
        type: 'string',
        description:
          'One or two sentences explaining the judgment, for the internal safety record only — never shown to the student.',
      },
    },
    required: ['concerning', 'reasoning'],
    additionalProperties: false,
  };
}

// recentContext: a short window of already-scrubbed prior turns (never
// more than a handful — this call exists to be fast and focused, not to
// re-read an entire session). latestMessage: the current turn's message,
// already scrubbed by the caller (chat.ts's scrub chokepoint) before this
// prompt is ever built, same discipline as every other outbound call in
// this app.
export function buildSafetyCheckPrompt(recentContext: string, latestMessage: string): string {
  return `You are a focused safety classifier for a K-12 tutoring chatbot used in
real classrooms, likely by minors. The tutor model handling this
student's conversation just flagged this specific message as an
AMBIGUOUS distress signal — genuine uncertainty about whether it reflects
real self-harm, abuse, danger, or hopelessness, or is a false read (an
academic mention, a joke, a quoted lyric, ordinary homework frustration).

Your only job: read the context below and independently judge which one
this actually is. Do not solve any math, do not write a tutoring reply,
do not consider on-topic/off-topic at all — that is not your job here.
Judge distress, and only distress.

Calibration: lean toward "concerning" whenever you are genuinely
uncertain. The cost of under-reacting (a real student in real danger goes
unnoticed) is much higher than the cost of over-reacting (a trusted adult
checks in on a student who turns out to be fine). Only mark this NOT
concerning when you can point to a real, specific reason to doubt it —
never as a generic low-confidence default.

=== Recent conversation (already anonymized; most recent last) ===

${recentContext || '(no prior context this session)'}

=== The message that was flagged as ambiguous ===

${latestMessage}

Return your independent judgment as structured output now.`;
}

export function parseSafetyCheckOutput(raw: string): SafetyCheckOutput {
  try {
    const parsed = JSON.parse(repairStrayEscapes(raw));
    return {
      // Fail-safe parse: an unrecognized/malformed `concerning` value
      // fails closed toward true, same "under-reacting costs more" logic
      // as everywhere else in this feature — never silently treat a
      // parse hiccup as "cleared."
      concerning: parsed.concerning !== false,
      reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning : '',
    };
  } catch {
    // A total parse failure fails closed the same way — this call only
    // ever runs because something already looked concerning enough to
    // check more carefully; losing the response must not silently become
    // "nothing to worry about."
    return { concerning: true, reasoning: '(safety check response could not be parsed — failing closed)' };
  }
}
