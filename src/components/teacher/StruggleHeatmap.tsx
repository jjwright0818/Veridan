'use client';

import { SEVERITY_COLOR, SEVERITY_RANK } from './engagementColors';

export interface HeatmapStruggle {
  topic: string;
  severity: 'mild' | 'moderate' | 'severe';
  confidence: 'low' | 'medium' | 'high';
}

export interface HeatmapStudent {
  ownerCode: string;
  name: string;
  struggles: HeatmapStruggle[];
}

export interface HeatmapTopic {
  topic: string;
  studentCount: number;
}

const EMPTY_CELL = '#f0efec';
// The colored severity square stays small — only the COLUMN itself needs
// to be wide, to give its horizontal (non-rotated) topic label room to
// wrap onto two lines instead of being squeezed into a rotated column.
// Topics are the SMALLER dimension on a real class (a class might have
// 25-30 students but rarely more than a handful of actively-struggled-
// with topics at once, since topics come from the curriculum, not from
// enrollment), so there's room to give each column real width instead of
// squeezing many narrow ones — rotated vertical text was solving for the
// wrong axis.
const CELL_SIZE = 36;
const COLUMN_WIDTH = 92;
const ROW_LABEL_WIDTH = 132;

// Caps at the top N topics by class-wide reach (dashboard overhaul item
// 8) — a class with many distinct topics would otherwise produce a
// column count that scrolls forever with no signal gain; the biggest
// "hot columns" are always the highest-reach ones anyway, so capping
// loses nothing that matters.
const MAX_COLUMNS = 8;

function severityForTopic(student: HeatmapStudent, topic: string): HeatmapStruggle['severity'] | null {
  // Same confidence exclusion as every other aggregate surface on this
  // dashboard (memory.ts's qualifyingStruggles) — a low-confidence flag
  // doesn't light up a cell here either. If duplicate entries for the
  // same topic ever exist, the worse one wins (a student's real risk on
  // a topic is never understated by an averaging or first-match pick).
  const matches = student.struggles.filter((s) => s.topic === topic && s.confidence !== 'low');
  if (matches.length === 0) return null;
  return matches.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])[0].severity;
}

// Topic x student matrix — the one pattern this dashboard had zero
// version of before (only aggregate-only donut/bar charts). Rows =
// students, columns = the highest-reach topics class-wide, cell = that
// student's severity on that topic (blank/muted if none). Built to make
// a "hot column" (whole class stuck on one topic) or "hot row" (one
// student stuck broadly) visible at a glance, per the research this
// dashboard overhaul is implementing.
//
// Column headers are plain text — topic is never a color-coder on this
// dashboard (item 1 of the readability pass), only a label. Cell fill is
// the ONLY color here, using the shared severity scale (severe/moderate/
// mild) — severity, not topic identity, is the "heat" this chart exists
// to show, and it's the same red/amber/gray the donut and roster now use
// too (see engagementColors.ts).
export default function StruggleHeatmap({
  students,
  topics,
}: {
  students: HeatmapStudent[];
  topics: HeatmapTopic[];
}) {
  const columns = topics.slice(0, MAX_COLUMNS);
  const overflowCount = Math.max(topics.length - columns.length, 0);

  if (columns.length === 0 || students.length === 0) {
    return <div style={{ color: '#bbb', fontSize: 14, padding: '32px 0' }}>No struggle topics recorded yet — nothing to map.</div>;
  }

  // Rows ordered by "how broadly this student is stuck across the shown
  // columns" descending — surfaces a hot row (one student struggling
  // widely) at the top rather than leaving row order arbitrary/alphabetical.
  const rows = [...students].sort((a, b) => {
    const scoreOf = (student: HeatmapStudent) =>
      columns.reduce((sum, c) => {
        const sev = severityForTopic(student, c.topic);
        return sum + (sev ? SEVERITY_RANK[sev] : 0);
      }, 0);
    return scoreOf(b) - scoreOf(a);
  });

  return (
    <div>
      <div style={{ overflowX: 'auto' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `${ROW_LABEL_WIDTH}px repeat(${columns.length}, ${COLUMN_WIDTH}px)`,
            gap: 5,
            width: 'max-content',
          }}
        >
          {/* Header row — plain horizontal text, wrapping onto up to two
              lines rather than rotating 90°. Rotated labels made sense
              only if columns had to stay narrow; they don't, since topics
              (columns) are reliably the smaller axis of this grid. */}
          <div />
          {columns.map((c) => (
            <div
              key={c.topic}
              title={`${c.topic} — ${c.studentCount} student${c.studentCount === 1 ? '' : 's'}`}
              style={{
                width: COLUMN_WIDTH,
                display: 'flex',
                justifyContent: 'center',
                paddingBottom: 6,
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  color: '#666',
                  fontWeight: 500,
                  lineHeight: 1.3,
                  textAlign: 'center',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                  maxWidth: COLUMN_WIDTH - 8,
                }}
              >
                {c.topic}
              </span>
            </div>
          ))}

          {/* Data rows */}
          {rows.map((r) => (
            <div key={r.ownerCode} style={{ display: 'contents' }}>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: '#222',
                  display: 'flex',
                  alignItems: 'center',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  paddingRight: 8,
                }}
                title={r.name}
              >
                {r.name}
              </div>
              {columns.map((c) => {
                const sev = severityForTopic(r, c.topic);
                return (
                  <div
                    key={c.topic}
                    style={{ width: COLUMN_WIDTH, display: 'flex', justifyContent: 'center' }}
                  >
                    <div
                      title={sev ? `${r.name} — ${c.topic}: ${sev}` : `${r.name} — no ${c.topic} struggle on record`}
                      style={{
                        width: CELL_SIZE,
                        height: CELL_SIZE,
                        borderRadius: 6,
                        background: sev ? SEVERITY_COLOR[sev] : EMPTY_CELL,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, marginTop: 16, fontSize: 12, color: '#666' }}>
        <span style={{ color: '#999', fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Severity</span>
        {(['severe', 'moderate', 'mild'] as const).map((sev) => (
          <span key={sev} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 12, height: 12, borderRadius: 3, background: SEVERITY_COLOR[sev] }} />
            {sev.charAt(0).toUpperCase() + sev.slice(1)}
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 12, borderRadius: 3, background: EMPTY_CELL }} />
          No struggle
        </span>
      </div>

      {overflowCount > 0 ? (
        <div style={{ fontSize: 11.5, color: '#999', marginTop: 8 }}>
          Showing the {columns.length} highest-reach topics — {overflowCount} more not shown.
        </div>
      ) : null}
    </div>
  );
}
