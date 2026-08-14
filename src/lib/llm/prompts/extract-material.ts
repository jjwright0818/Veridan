// Extraction + classification prompts for newly uploaded teacher
// materials. Every estimate this produces is shown to the teacher as an
// unreviewed suggestion (materials.reviewed_at stays null until they
// confirm or edit it) — never applied silently, and never embedded
// until reviewed. See claude/implementation.md Phase 2 for the full
// pipeline this feeds into.

export function buildClassificationInstructions(
  existingSections: { id: string; title: string; itemNames: string[] }[],
  existingTopics: string[] = []
): string {
  const sectionList =
    existingSections.length > 0
      ? existingSections
          .map((s) => {
            const contents =
              s.itemNames.length > 0 ? ` — already contains: ${s.itemNames.join(', ')}` : ' — empty so far';
            return `- ${s.id}: "${s.title}"${contents}`;
          })
          .join('\n')
      : '(none yet — this is the first material uploaded for this course)';

  const topicList =
    existingTopics.length > 0
      ? existingTopics.map((t) => `"${t}"`).join(', ')
      : '(none yet — this is the first material uploaded for this course)';

  return `Existing sections for this course:
${sectionList}

Existing topics already used elsewhere in this course: ${topicList}

Estimate the following. Be conservative: if you are not confident,
default to the stated fallback rather than guessing.

- sectionId: the id of the existing section (from the list above) this
  belongs to, or null if none fit.

  A section should represent one coherent teaching unit — typically one
  week's topic, one lecture, or one standalone unit — not "everything
  uploaded for this course." Judge fit by topic, using each section's
  title AND its listed contents, not by picking whichever section
  happens to exist. A broad overview document (a syllabus, a course
  outline) is its own section and should almost never be reused as a
  catch-all for other materials — a problem set or lecture on a specific
  week's topic belongs in a section about that week/topic, even if the
  only existing section right now is the syllabus. When genuinely
  unsure whether something fits an existing section, prefer creating a
  new, more specific one (sectionId: null) over folding distinct topical
  content into a broad or unrelated existing section.

- newSectionTitle: only set if sectionId is null — a short title for a
  new section this material should go in (e.g. "Week 2: Evaluating
  Limits Analytically", not just "Week 2" or the bare filename). Default
  to a title derived from the filename only if the document gives no
  usable topic.
- type: the material type (e.g. "Lecture notes", "Problem set",
  "Homework", "Reading", "Rubric", "Answer key"). Default: "Homework".
- name: a display name for this item. Default: the original filename
  (given to you separately — do not invent one if the document has no
  clear title).
- taughtDate: only set if newSectionTitle is set (this is a
  section-level property, not applied to existing sections) AND the
  document explicitly states an absolute calendar date this was taught.
  Default: null.
- dueDate, closesDate: only set if the document explicitly states an
  ABSOLUTE calendar date (e.g. "Due: April 6", "Due: 4/6/2026") that you
  can convert directly to YYYY-MM-DD. A relative-only reference — "due
  at the end of week 2", "due next Monday", "due one week after
  posting", or anything else that requires knowing the course's actual
  calendar to resolve — is NOT a date you can compute. In that case you
  MUST return null. Never invent, approximate, or compute a calendar
  date from a relative reference, and never return anything in this
  field that is not a literal "YYYY-MM-DD" string or null — a
  non-conforming value breaks the system that stores it.
- access: "Students", "Bot only", or "Hidden". If the content looks
  like an answer key, solutions, or anything a student shouldn't see
  directly, or if you are unsure, default to the MORE restrictive
  option (Hidden over Bot only over Students).
- prerequisites: an array of existing section ids (from the list above)
  that the section this belongs to should require completion of first.
  Default: empty array. Only relevant if this material is going into a
  brand new section — leave empty if assigning to an existing section.
- topics: every distinct concept this document actually covers or
  teaches (e.g. "product rule", "squeeze theorem"), as a short general
  name each — not a summary of the document, and not restated per
  problem if the same concept applies to several. Empty array if this
  document doesn't meaningfully teach any identifiable concept (e.g. a
  syllabus or logistics page).

  Check the existing topics list above FIRST for each concept you
  identify: if this document's concept is genuinely the same thing an
  existing topic already names — even if you'd naturally phrase it
  differently — reuse that EXACT existing string, do not mint a
  rephrasing of it ("derivatives of rational functions" when "quotient
  rule" already exists and means the same thing is wrong; use "quotient
  rule"). Struggle tracking groups students by exact topic string, so a
  near-duplicate silently splits one real signal into two. Only add a
  genuinely new topic string for a concept that isn't already covered by
  anything in the existing list. When a document covers a broader or
  narrower slice of an existing topic (e.g. existing "differentiation",
  this document is specifically "implicit differentiation"), prefer
  adding the more specific new topic alongside the existing broader one
  rather than either collapsing into it or replacing it — both can be
  true (list both) when the document genuinely teaches the narrower
  thing as its own step.
- problemNumbers: every numbered problem/question this document
  contains, as plain integers (e.g. a document with "1.", "2.", ...
  "15." headings returns [1, 2, ..., 15]). This is a simple presence
  check, not a judgment call — list every number you can actually see
  used as a problem/question heading, in the document as given. Empty
  array if this document has no numbered problems at all (lecture
  notes, a reading, a syllabus).

Dates must be "YYYY-MM-DD" format or null — no other format, and no
free-text description of timing, ever. Every estimate you make will be
shown to the teacher as an unreviewed suggestion, not applied silently —
accuracy matters, but so does flagging genuine uncertainty rather than
forcing a confident-sounding guess.`;
}

