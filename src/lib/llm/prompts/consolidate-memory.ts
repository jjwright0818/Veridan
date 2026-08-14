import type { StudentStruggle } from '@/lib/chat/memorySchema';
import { MAX_STRUGGLES } from '@/lib/chat/memorySchema';

// Nightly batched student-memory consolidation prompt — replaces the
// per-turn struggling/topic fields dropped from live chat earlier this
// session. Runs once per student per night, batched (src/lib/chat/memory.ts),
// never per-turn — the whole point is zero per-turn token cost for this
// signal while still producing a genuine merged record, not a naive log.
// Luna (ORDINARY_CHAT_MODEL), not Terra — real pricing math ruled Terra
// out for this job (see AUDIT.md-era planning notes): this is everyday
// judgment over a day's transcript, not the hard-reasoning tier.

export interface ConsolidateMemoryTurn {
  role: 'user' | 'assistant';
  content: string;
  materialId: string | null;
  problemLabel: string | null;
}

function formatTranscript(turns: ConsolidateMemoryTurn[]): string {
  if (turns.length === 0) return '(no messages today)';
  return turns
    .map((t) => {
      if (t.role === 'user') return `Student: ${t.content}`;
      const attribution = t.materialId ? ` [re: material ${t.materialId}${t.problemLabel ? `, ${t.problemLabel}` : ''}]` : '';
      return `Tutor${attribution}: ${t.content}`;
    })
    .join('\n\n');
}

function formatExistingStruggles(existing: StudentStruggle[] | null): string {
  if (!existing || existing.length === 0) return 'No prior record — first consolidation for this student.';
  return JSON.stringify(existing, null, 2);
}

function formatCanonicalTopics(canonicalTopics: string[]): string {
  if (canonicalTopics.length === 0) return '(none yet — this class has no materials with extracted topics)';
  return canonicalTopics.map((t) => `"${t}"`).join(', ');
}

// batchDate: the UTC calendar date (YYYY-MM-DD) the transcript below is
// drawn from — "today" throughout the instructions below refers to this
// date, not the date this batch actually runs (which is always the day
// after, since this only ever runs on yesterday's finished conversations).
//
// canonicalTopics: this class's materials.topics vocabulary (the same
// curated list the ingestion classifier already builds and re-uses per
// extract-material.ts's "Struggle tracking groups students by exact
// topic string" comment) — passed in so struggle topics get worded the
// same way across students/nights instead of each consolidation run
// inventing its own free-text phrasing for the same underlying issue,
// which used to silently split one real signal into N differently-worded
// buckets and break any class-wide aggregate (the teacher dashboard's
// bar chart in particular).
export function buildConsolidateMemoryPrompt(
  existingStruggles: StudentStruggle[] | null,
  canonicalTopics: string[],
  batchDate: string,
  turns: ConsolidateMemoryTurn[]
): string {
  return `You are maintaining a running, per-student memory of genuine academic
struggles for a math tutoring app, updated once per night from that
day's full conversation. This is NOT a transcript log — it is a small,
current, decision-useful record a teacher might glance at, and that the
tutor itself may draw on later. Your job tonight is to produce the
REVISED, MERGED memory after folding in today's evidence — never just
the old list with today appended.

For each struggle already on record below, decide, using ONLY today's
transcript as evidence:
- KEEP it (unchanged) if today gives no evidence either way — don't
  drop or alter something just because it didn't come up today.
- UPDATE it (adjust severity/confidence/trend/lastObserved/evidenceNote)
  if today's transcript still shows it, whether the same, worse, or
  showing partial improvement (trend: "improving") but not yet resolved.
- DROP it ENTIRELY if today's transcript shows the student has actually
  worked past it — e.g. handling the same kind of problem correctly
  now, or explicitly demonstrating the earlier gap is closed. A dropped
  struggle should not reappear later just because it's easy to keep
  around — the whole point of tonight's merge is that a student who
  has genuinely moved on gets to move on, not carry an old mistake
  forever.

Then look for genuinely new signal in today's transcript not already
covered by an existing entry, and add new entries for it (trend: "new").
A single passing mention or one honest mistake is NOT enough on its own
to add a new entry — look for a real pattern (repeated errors on the
same kind of step, explicit confusion articulated more than once, a
concept the student visibly could not apply after being shown it) or a
severe-but-isolated conceptual gap worth flagging even once. A clean day
with no real struggles should produce an empty array, or the array
unchanged from before minus anything resolved — never manufacture a
struggle just to have something to report.

Cap the result at ${MAX_STRUGGLES} entries total. If merging keeps or
adds more than that, keep only the ${MAX_STRUGGLES} most severe/highest-
confidence ones and drop the rest — never silently truncate the array in
input order, actually judge which ones matter most.

For every struggle's "topic" field — new or carried-over-and-updated —
choose the closest matching entry from this class's canonical topic list
below instead of inventing your own phrasing, even if you'd naturally
word it differently. This is the same discipline material ingestion
already applies to its own topics field: struggle tracking groups
students by the EXACT topic string, so "forgetting the chain rule" and
"chain rule mistakes" for two different students silently become two
buckets instead of one real signal. Only fall back to a new, generic
topic label of your own when the struggle genuinely does not match
anything on the list closely enough to be honest about it — that should
be the rare exception, not the default. (evidenceNote is still free
text — put the specific detail there, keep topic itself constrained to
the list.)

This class's canonical topic list: ${formatCanonicalTopics(canonicalTopics)}

Also write teacherSummary: one or two plain-English sentences a teacher
could read at a glance to understand this student's current state —
empty string if there's genuinely nothing worth flagging.

Separately — and this is a distinct, higher-stakes judgment from
academic struggle tracking above — read today's FULL transcript as a
whole and set distressFlag: true only if it shows genuine concerning
distress (self-harm ideation, abuse, danger, or hopelessness). This is a
backstop, not a re-check: every message today already passed through
its own real-time detection layer as it happened, so this field exists
specifically to catch a pattern that only becomes visible across the
WHOLE day — e.g. a thread of escalating hopelessness spread across
several separate, individually-unremarkable messages — not to
second-guess anything that already tripped (or didn't trip) in the
moment. Lean toward true whenever you're genuinely uncertain — the cost
of missing a real signal here is far higher than a false alarm. If true,
write a short, specific distressReasoning note (not a full transcript
quote) explaining what in today's conversation prompted it; leave
distressReasoning as an empty string when distressFlag is false.

=== Existing memory (before today, ${batchDate}) ===

${formatExistingStruggles(existingStruggles)}

=== Today's full conversation (${batchDate}, chronological, across all of this student's sessions that day) ===

${formatTranscript(turns)}

Return the revised, merged memory as your structured output now.`;
}
