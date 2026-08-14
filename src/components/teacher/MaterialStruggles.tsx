'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronRight } from 'lucide-react';
import { api } from '@/lib/api';

// The one piece of the old standalone "Insights" tab (StruggleInsights.tsx,
// removed) that the engagement dashboard's donut/bar/roster genuinely didn't
// cover: a per-material, per-problem breakdown ("N students struggled on
// Problem 5 of Homework 4"). Everything else that tab showed — a topic-level
// "broader concept patterns" list — was already subsumed by this dashboard's
// Topic reach bar chart, so it wasn't carried forward. Same data source
// (src/lib/chat/insights.ts's getStruggleInsights, via the pre-existing
// /api/classes/[id]/struggles route) — only the presentation moved.
interface MaterialStruggle {
  materialId: string;
  materialName: string;
  problemLabel: string | null;
  studentCount: number;
  lastSeen: string;
}

// One row per (material, problemLabel) group, as returned by the API,
// re-aggregated to one row per DISTINCT material for the top-level list —
// a material with several flagged problems used to repeat its name once
// per problem at the top level, which buried the actual "hardest file"
// ranking under noise. Each group's `entries` (still one per
// (material, problemLabel), unaggregated) is what the expand affordance
// below reveals.
interface MaterialGroup {
  materialId: string;
  materialName: string;
  totalStudentCount: number;
  lastSeen: string;
  entries: MaterialStruggle[];
}

function plural(n: number): string {
  return n === 1 ? 'student' : 'students';
}

function relativeDay(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// getStruggleInsights (src/lib/chat/insights.ts) returns a flat list of
// (material, problemLabel) groups already sorted by studentCount
// descending. That's the right order for "which specific problem is
// hardest," but the wrong order for "which FILE is hardest" once a
// material has more than one flagged problem — summing per material and
// re-sorting here is what actually answers the latter. Grouping is a
// plain reduce over the already-fetched list (materials.length is a
// single class's worth of rows, so no need to push this into the fetch
// layer — same "aggregate client-side over one small fetch" call the
// rest of this dashboard makes).
function groupByMaterial(materials: MaterialStruggle[]): MaterialGroup[] {
  const groups = new Map<string, MaterialGroup>();
  for (const m of materials) {
    const existing = groups.get(m.materialId);
    if (existing) {
      existing.totalStudentCount += m.studentCount;
      existing.entries.push(m);
      if (m.lastSeen > existing.lastSeen) existing.lastSeen = m.lastSeen;
    } else {
      groups.set(m.materialId, {
        materialId: m.materialId,
        materialName: m.materialName,
        totalStudentCount: m.studentCount,
        lastSeen: m.lastSeen,
        entries: [m],
      });
    }
  }
  for (const g of groups.values()) {
    g.entries.sort((a, b) => b.studentCount - a.studentCount);
  }
  return [...groups.values()].sort((a, b) => b.totalStudentCount - a.totalStudentCount);
}

// Not built: normalizing each count by how many students ATTEMPTED that
// material. That aggregate doesn't exist cleanly anywhere in this
// codebase today (it would need a new chat_messages/chat_sessions
// distinct-student-per-material query, i.e. new instrumentation-adjacent
// work) — skipped per this task's own explicit instruction to skip
// rather than build something fragile.
//
// Readability pass fix (item 7): the old copy — "1 student were working
// through X.txt" — had a subject-verb agreement bug (always "were",
// regardless of count) AND framed this as activity-log narration
// ("working through") rather than actually stating the struggle, even
// though this section exists specifically to answer "what's the hardest
// problem right now." Fixed by leading with "struggled with" (a verb
// that doesn't conjugate by number, so the grammar bug can't recur) and
// adding an explicit "#N hardest" rank marker — now on the per-material
// row, since that's the primary ranked list once a material's several
// flagged problems are rolled into one entry (see groupByMaterial above).
// problemLabel is only ever named when the underlying data actually has
// one (see insights.ts — a struggle's problemLabel is null whenever a
// student's record only ties the struggle to a material generally, not a
// specific problem within it); this component never fabricates that
// specificity — a null problemLabel in the expanded per-problem list is
// shown honestly as "General," not as an invented problem number.
export default function MaterialStruggles({ classId }: { classId: string }) {
  const [materials, setMaterials] = useState<MaterialStruggle[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [materialFilter, setMaterialFilter] = useState<string>('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    api<{ materials: MaterialStruggle[] }>(`/api/classes/${classId}/struggles`).then(({ data, error }) => {
      if (cancelled) return;
      if (error) setError(error);
      else setMaterials(data?.materials ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  const groups = useMemo(() => groupByMaterial(materials ?? []), [materials]);

  const distinctMaterials = useMemo(() => groups.map((g) => [g.materialId, g.materialName] as const), [groups]);

  const visible = useMemo(() => {
    if (materialFilter === 'all') return groups;
    return groups.filter((g) => g.materialId === materialFilter);
  }, [groups, materialFilter]);

  function toggleExpanded(materialId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(materialId)) next.delete(materialId);
      else next.add(materialId);
      return next;
    });
  }

  if (error || materials === null || materials.length === 0) {
    // Quiet no-op when there's nothing to show — this section is additive
    // detail on top of the charts above, not a required part of the page.
    return null;
  }

  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 4, flexWrap: 'wrap' }}>
        <h3 style={{ fontSize: 13, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Assignment-specific struggles
        </h3>
        {distinctMaterials.length > 1 ? (
          <select
            value={materialFilter}
            onChange={(e) => setMaterialFilter(e.target.value)}
            style={{
              fontSize: 12.5,
              color: '#333',
              padding: '5px 9px',
              borderRadius: 8,
              border: '1px solid rgba(0,0,0,0.13)',
              background: '#fff',
            }}
          >
            <option value="all">All assignments</option>
            {distinctMaterials.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <div style={{ fontSize: 12, color: '#aaa', marginBottom: 12 }}>Ranked worst first, by how many students struggled.</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {visible.length === 0 ? (
          <div style={{ fontSize: 13.5, color: '#bbb', padding: '4px 2px' }}>No struggles recorded for this assignment.</div>
        ) : null}
        {visible.map((g, i) => {
          const isExpandable = g.entries.length > 1;
          const isOpen = isExpandable && expanded.has(g.materialId);
          return (
            <div
              key={g.materialId}
              style={{
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.08)',
                borderRadius: 10,
                overflow: 'hidden',
              }}
            >
              <div
                role={isExpandable ? 'button' : undefined}
                tabIndex={isExpandable ? 0 : undefined}
                aria-expanded={isExpandable ? isOpen : undefined}
                aria-controls={isExpandable ? `struggle-group-${g.materialId}` : undefined}
                onClick={isExpandable ? () => toggleExpanded(g.materialId) : undefined}
                onKeyDown={
                  isExpandable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleExpanded(g.materialId);
                        }
                      }
                    : undefined
                }
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '12px 14px',
                  cursor: isExpandable ? 'pointer' : 'default',
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 700, color: '#bbb', minWidth: 16, marginTop: 3, flexShrink: 0 }}>#{i + 1}</span>
                <AlertCircle size={16} color="#d97706" style={{ marginTop: 2, flexShrink: 0 }} />
                <div style={{ fontSize: 14, color: '#222', lineHeight: 1.5, flex: 1 }}>
                  <strong>{g.totalStudentCount}</strong> {plural(g.totalStudentCount)} struggled with <strong>{g.materialName}</strong>{' '}
                  <span style={{ color: '#aaa' }}>— {relativeDay(g.lastSeen)}</span>
                </div>
                {isExpandable ? (
                  <ChevronRight
                    size={16}
                    color="#bbb"
                    style={{
                      marginTop: 3,
                      flexShrink: 0,
                      transform: isOpen ? 'rotate(90deg)' : 'none',
                      transition: 'transform 0.15s ease',
                    }}
                  />
                ) : null}
              </div>
              {isExpandable && isOpen ? (
                <div
                  id={`struggle-group-${g.materialId}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    padding: '2px 14px 12px 42px',
                    background: '#fafafa',
                    borderTop: '1px solid rgba(0,0,0,0.06)',
                  }}
                >
                  {g.entries.map((entry, j) => (
                    <div
                      key={`${entry.materialId}-${entry.problemLabel ?? ''}`}
                      style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13, color: '#444', padding: '6px 0' }}
                    >
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: '#ccc', minWidth: 14, flexShrink: 0 }}>{j + 1}.</span>
                      <span>
                        <strong>{entry.problemLabel ?? 'General'}</strong> — <strong>{entry.studentCount}</strong> {plural(entry.studentCount)}{' '}
                        <span style={{ color: '#aaa' }}>({relativeDay(entry.lastSeen)})</span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
