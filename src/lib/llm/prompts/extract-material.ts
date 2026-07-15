// Extraction + classification prompts for newly uploaded teacher
// materials. Every estimate this produces is shown to the teacher as an
// unreviewed suggestion (materials.reviewed_at stays null until they
// confirm or edit it) — never applied silently, and never embedded
// until reviewed. See claude/implementation.md Phase 2 for the full
// pipeline this feeds into.

export function buildClassificationInstructions(existingSections: { id: string; title: string }[]): string {
  const sectionList =
    existingSections.length > 0
      ? existingSections.map((s) => `- ${s.id}: "${s.title}"`).join('\n')
      : '(none yet — this is the first material uploaded for this course)';

  return `Existing sections for this course:
${sectionList}

Estimate the following. Be conservative: if you are not confident,
default to the stated fallback rather than guessing.

- sectionId: the id of the existing section (from the list above) this
  belongs to, or null if none fit.
- newSectionTitle: only set if sectionId is null — a short title for a
  new section this material should go in. Default to a title derived
  from the filename if genuinely unclear.
- type: the material type (e.g. "Lecture notes", "Problem set",
  "Homework", "Reading", "Rubric", "Answer key"). Default: "Homework".
- name: a display name for this item. Default: the original filename
  (given to you separately — do not invent one if the document has no
  clear title).
- taughtDate: only set if newSectionTitle is set (this is a
  section-level property, not applied to existing sections) AND the
  document explicitly states a date this was taught. Default: null.
- dueDate, closesDate: only set if the document itself states them
  explicitly (e.g. "Due: April 6"). Default: null for both.
- access: "Students", "Bot only", or "Hidden". If the content looks
  like an answer key, solutions, or anything a student shouldn't see
  directly, or if you are unsure, default to the MORE restrictive
  option (Hidden over Bot only over Students).
- prerequisites: an array of existing section ids (from the list above)
  that the section this belongs to should require completion of first.
  Default: empty array. Only relevant if this material is going into a
  brand new section — leave empty if assigning to an existing section.

Dates must be "YYYY-MM-DD" format or null. Every estimate you make will
be shown to the teacher as an unreviewed suggestion, not applied
silently — accuracy matters, but so does flagging genuine uncertainty
rather than forcing a confident-sounding guess.`;
}

