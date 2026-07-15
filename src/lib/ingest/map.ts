import type { MaterialRow } from './pipeline';

export type Access = 'Students' | 'Bot only' | 'Hidden';

// Answers "was this cut off or does it genuinely stop here" — three
// distinct outcomes, not a single present/absent value, because those
// are three different facts a teacher needs told apart:
//  - found: the anchor matched and there's real text after it — quote it.
//  - file-end: the anchor matched right at (or near) the end of the
//    saved content — this really is the last thing extracted.
//  - unknown: the anchor couldn't be located at all (formatting drift
//    between Mathpix's per-line output and its full-document markdown) —
//    we genuinely don't know, and that's different from confirmed file-end.
export type ContextAfter = { status: 'found'; text: string } | { status: 'file-end' } | { status: 'unknown' };

export interface FlaggedLine {
  index: number;
  text: string;
  confidence: number;
  page?: number;
  suggestedText?: string;
  contextAfter: ContextAfter;
}

const CONTEXT_LENGTH = 200;
const ANCHOR_LENGTH = 40;

// Mathpix's lines.json text and its .mmd content come from the same job
// but aren't guaranteed to match character-for-character (different
// serializations of the same recognition result), so this anchors on a
// short, whitespace-normalized tail of the line rather than the whole
// thing — short enough to tolerate minor formatting drift, long enough
// to be a distinctive match rather than a false hit.
function findContextAfter(content: string | null, lineText: string): ContextAfter {
  if (!content) return { status: 'unknown' };
  const anchor = lineText.trim().replace(/\s+/g, ' ').slice(-ANCHOR_LENGTH);
  if (anchor.length < 10) return { status: 'unknown' };

  const normalized = content.replace(/\s+/g, ' ');
  const idx = normalized.indexOf(anchor);
  if (idx === -1) return { status: 'unknown' };

  const after = normalized.slice(idx + anchor.length, idx + anchor.length + CONTEXT_LENGTH).trim();
  return after.length > 0 ? { status: 'found', text: after } : { status: 'file-end' };
}

export interface ClientMaterial {
  id: string;
  name: string;
  type: string;
  dueDate: string | null;
  opensDate: string | null;
  closesDate: string | null;
  access: Access;
  status: string;
  flaggedLineCount: number;
  flaggedLines: FlaggedLine[];
  reviewedAt: string | null;
}

export interface SectionRow {
  id: string;
  class_id: string;
  title: string;
  taught_date: string | null;
  position: number;
  prerequisites: string[];
  created_at: string;
}

export interface ClientSection {
  id: string;
  title: string;
  taughtDate: string | null;
  prerequisites: string[];
  items: ClientMaterial[];
}

// line_confidences is already the fully-filtered flagged set by the time
// it reaches here (stage-1 numeric+math gate in mathpix.ts, stage-2
// OpenAI verdict in pipeline.ts, both applied before insert) — this just
// attaches each entry's stored-array index, which clearing a flag uses
// to identify the right entry regardless of which others have already
// been cleared.
export function toClientMaterial(row: MaterialRow): ClientMaterial {
  const flaggedLines = (row.line_confidences ?? []).map((line, index) => ({
    ...line,
    index,
    contextAfter: findContextAfter(row.content, line.text),
  }));

  return {
    id: row.id,
    name: row.name,
    type: row.type,
    dueDate: row.due_date,
    opensDate: row.opens_date,
    closesDate: row.closes_date,
    access: row.access,
    status: row.status,
    flaggedLineCount: row.flagged_line_count,
    flaggedLines,
    reviewedAt: row.reviewed_at,
  };
}

export function toClientSection(row: SectionRow, items: ClientMaterial[]): ClientSection {
  return {
    id: row.id,
    title: row.title,
    taughtDate: row.taught_date,
    prerequisites: row.prerequisites,
    items,
  };
}
