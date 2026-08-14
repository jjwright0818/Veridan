'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Info, Search, X } from 'lucide-react';
import StudentDetailDrawer, { type DrawerStudent } from '@/components/teacher/StudentDetailDrawer';
import { SEVERITY_COLOR, SEVERITY_LABEL, TREND_COLOR, TREND_LABEL } from '@/components/teacher/engagementColors';

export interface RosterStruggle {
  topic: string;
  severity: 'mild' | 'moderate' | 'severe';
  confidence: 'low' | 'medium' | 'high';
  trend: 'new' | 'persisting' | 'improving';
  firstObserved: string;
  lastObserved: string;
  evidenceNote: string;
  materialId: string | null;
  materialName: string | null;
  problemLabel: string | null;
}

export interface RosterEngagementRow {
  ownerCode: string;
  name: string;
  status: 'struggling' | 'onpar' | 'inactive';
  primaryTopic: string | null;
  primarySeverity: 'mild' | 'moderate' | 'severe' | null;
  primaryConfidence: 'low' | 'medium' | 'high' | null;
  primaryEvidenceNote: string | null;
  severityRank: number;
  trend: 'new' | 'persisting' | 'improving' | null;
  priorityScore: number;
  teacherSummary: string | null;
  lastMessageAt: string | null;
  struggles: RosterStruggle[];
}

export interface FacetOption<T extends string> {
  value: T;
  studentCount: number;
}

function relativeDay(iso: string | null): string {
  if (!iso) return 'Never';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

// A struggle qualifies for filtering/faceting the same way it qualifies
// for the roster's status column and the charts — confidence !== 'low'.
// Kept identical to memory.ts's qualifyingStruggles so a facet selection
// here can never surface a student the charts wouldn't also count under
// that topic/severity/trend. See memory.ts for the full reasoning.
function qualifies(s: RosterStruggle): boolean {
  return s.confidence !== 'low';
}

function StatusCell({ row }: { row: RosterEngagementRow }) {
  if (row.status === 'struggling') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: SEVERITY_COLOR[row.primarySeverity ?? 'mild'], flexShrink: 0 }} />
        <span style={{ color: '#222' }}>{row.primaryTopic}</span>
        <span style={{ fontSize: 11.5, color: '#999' }}>· {SEVERITY_LABEL[row.primarySeverity ?? 'mild']}</span>
        {row.primaryEvidenceNote ? (
          <span title={row.primaryEvidenceNote} style={{ display: 'inline-flex', color: '#aaa', cursor: 'help' }}>
            <Info size={13} strokeWidth={2} />
          </span>
        ) : null}
      </div>
    );
  }
  if (row.status === 'inactive') {
    return <span style={{ color: '#999', fontStyle: 'italic' }}>Inactive</span>;
  }
  return <span style={{ color: '#0ca30c', fontWeight: 600 }}>On track</span>;
}

// Trend's own two-tone color language (item 3) — distinct from
// severity's solid-fill dot in the Primary struggle column, so a teacher
// scanning the table never mistakes "Persisting" (amber-brown) for a
// severity indicator, and can no longer confuse it with "Improving"
// (green) the way the old same-colored badge did.
function TrendCell({ trend }: { trend: RosterStruggle['trend'] | null }) {
  if (!trend) return <span style={{ color: '#bbb' }}>—</span>;
  const { text, bg } = TREND_COLOR[trend];
  return (
    <span
      style={{
        display: 'inline-flex',
        fontSize: 12,
        fontWeight: 700,
        padding: '3px 9px',
        borderRadius: 20,
        color: text,
        background: bg,
        whiteSpace: 'nowrap',
      }}
    >
      {TREND_LABEL[trend]}
    </span>
  );
}

function Chip({
  label,
  count,
  selected,
  color,
  onClick,
}: {
  label: string;
  count: number;
  selected: boolean;
  color?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 12.5,
        fontWeight: selected ? 700 : 500,
        padding: '5px 11px',
        borderRadius: 20,
        border: selected ? '1px solid var(--acc, #e8637a)' : '1px solid rgba(0,0,0,0.12)',
        background: selected ? 'rgba(232,99,122,0.1)' : '#fff',
        color: selected ? '#111' : '#555',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      {color ? <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} /> : null}
      {label}
      <span style={{ color: selected ? '#c24a5f' : '#aaa' }}>({count})</span>
    </button>
  );
}

// Roster + the filter bar that scopes it (dashboard overhaul items 2-5):
// name search, topic/severity/trend facets (controlled from the parent
// so the donut can drive the SAME severity-filter state rather than a
// second mechanism — see EngagementDashboard's selectedSeverities), a
// per-student detail drawer, and a trend-aware default sort
// (priorityScore, computed server-side in memory.ts) in place of the old
// severity-only sort.
//
// Topic is plain text here — never a color-coder (item 1) — so unlike
// severity/trend, topic chips carry no color dot.
export default function EngagementRoster({
  rows,
  topicFacets,
  severityFacets,
  trendFacets,
  selectedTopics,
  selectedSeverities,
  selectedTrends,
  onToggleTopic,
  onToggleSeverity,
  onToggleTrend,
  onClearFilters,
}: {
  rows: RosterEngagementRow[];
  topicFacets: FacetOption<string>[];
  severityFacets: FacetOption<'mild' | 'moderate' | 'severe'>[];
  trendFacets: FacetOption<'new' | 'persisting' | 'improving'>[];
  selectedTopics: Set<string>;
  selectedSeverities: Set<string>;
  selectedTrends: Set<string>;
  onToggleTopic: (topic: string) => void;
  onToggleSeverity: (severity: string) => void;
  onToggleTrend: (trend: string) => void;
  onClearFilters: () => void;
}) {
  const [sortDesc, setSortDesc] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedRow, setSelectedRow] = useState<RosterEngagementRow | null>(null);

  // Zero-count facets are pure noise (item 6) — "Severe (0)" competing
  // visually with real, non-zero options. Hidden entirely rather than
  // grayed-out/disabled: with only 3 possible values per facet, a hidden
  // option is never a surprising "where did it go", and this keeps the
  // filter bar from growing a disabled-state visual language of its own.
  const nonZeroSeverityFacets = useMemo(() => severityFacets.filter((f) => f.studentCount > 0), [severityFacets]);
  const nonZeroTrendFacets = useMemo(() => trendFacets.filter((f) => f.studentCount > 0), [trendFacets]);

  const hasActiveFilters = selectedTopics.size > 0 || selectedSeverities.size > 0 || selectedTrends.size > 0 || search.trim().length > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (q && !row.name.toLowerCase().includes(q)) return false;
      const qualifying = row.struggles.filter(qualifies);
      if (selectedTopics.size > 0 && !qualifying.some((s) => selectedTopics.has(s.topic))) return false;
      if (selectedSeverities.size > 0 && !qualifying.some((s) => selectedSeverities.has(s.severity))) return false;
      if (selectedTrends.size > 0 && !qualifying.some((s) => selectedTrends.has(s.trend))) return false;
      return true;
    });
  }, [rows, search, selectedTopics, selectedSeverities, selectedTrends]);

  const sorted = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => (sortDesc ? b.priorityScore - a.priorityScore : a.priorityScore - b.priorityScore));
    return copy;
  }, [filtered, sortDesc]);

  const drawerStudent: DrawerStudent | null = selectedRow
    ? {
        ownerCode: selectedRow.ownerCode,
        name: selectedRow.name,
        teacherSummary: selectedRow.teacherSummary,
        lastMessageAt: selectedRow.lastMessageAt,
        struggles: selectedRow.struggles,
      }
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* One coherent filter bar (item 3) — search + all three facets +
          clear-all, not three disconnected controls. */}
      <div
        style={{
          background: '#fff',
          border: '1px solid rgba(0,0,0,0.09)',
          borderRadius: 14,
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '0 1 240px', minWidth: 180 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#aaa' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search students by name…"
              style={{
                width: '100%',
                padding: '8px 10px 8px 30px',
                border: '1px solid rgba(0,0,0,0.13)',
                borderRadius: 9,
                fontSize: 13.5,
                color: '#111',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>
          {hasActiveFilters ? (
            <button
              onClick={() => {
                setSearch('');
                onClearFilters();
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 12.5,
                color: '#888',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '4px 6px',
              }}
            >
              <X size={13} /> Clear filters
            </button>
          ) : null}
          <span style={{ fontSize: 12.5, color: '#aaa', marginLeft: 'auto' }}>
            {sorted.length} of {rows.length} student{rows.length === 1 ? '' : 's'}
          </span>
        </div>

        {topicFacets.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {topicFacets.map((f) => (
              <Chip
                key={f.value}
                label={f.value}
                count={f.studentCount}
                selected={selectedTopics.has(f.value)}
                onClick={() => onToggleTopic(f.value)}
              />
            ))}
          </div>
        ) : null}

        {/* Zero-count severity/trend options are hidden entirely (item 6)
            rather than shown at equal weight — with only 3 possible
            values each, an entire row can legitimately have nothing to
            show (e.g. no "new" struggles this week), so each row itself
            is also conditional. */}
        {nonZeroSeverityFacets.length > 0 || nonZeroTrendFacets.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {nonZeroSeverityFacets.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#999', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Severity</span>
                {nonZeroSeverityFacets.map((f) => (
                  <Chip
                    key={f.value}
                    label={SEVERITY_LABEL[f.value]}
                    count={f.studentCount}
                    selected={selectedSeverities.has(f.value)}
                    color={SEVERITY_COLOR[f.value]}
                    onClick={() => onToggleSeverity(f.value)}
                  />
                ))}
              </div>
            ) : null}
            {nonZeroTrendFacets.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#999', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Trend</span>
                {nonZeroTrendFacets.map((f) => (
                  <Chip
                    key={f.value}
                    label={TREND_LABEL[f.value]}
                    count={f.studentCount}
                    selected={selectedTrends.has(f.value)}
                    color={TREND_COLOR[f.value].text}
                    onClick={() => onToggleTrend(f.value)}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div style={{ background: '#fff', border: '1px solid rgba(0,0,0,0.09)', borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(0,0,0,0.08)', background: '#fafafa' }}>
                <th style={{ textAlign: 'left', padding: '11px 16px', color: '#888', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Student
                </th>
                <th
                  onClick={() => setSortDesc((v) => !v)}
                  style={{
                    textAlign: 'left',
                    padding: '11px 16px',
                    color: '#888',
                    fontSize: 12,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.03em',
                    cursor: 'pointer',
                    userSelect: 'none',
                    whiteSpace: 'nowrap',
                  }}
                  title="Sort by priority (new/severe first)"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Primary struggle
                    {sortDesc ? <ArrowDown size={11} strokeWidth={2.5} /> : <ArrowUp size={11} strokeWidth={2.5} />}
                  </span>
                </th>
                <th style={{ textAlign: 'left', padding: '11px 16px', color: '#888', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Trend
                </th>
                <th style={{ textAlign: 'left', padding: '11px 16px', color: '#888', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Teacher summary
                </th>
                <th style={{ textAlign: 'left', padding: '11px 16px', color: '#888', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>
                  Last active
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: '28px 16px', textAlign: 'center', color: '#bbb', fontSize: 13.5 }}>
                    No students match these filters.
                  </td>
                </tr>
              ) : (
                sorted.map((row, i) => (
                  <tr
                    key={row.ownerCode}
                    onClick={() => setSelectedRow(row)}
                    style={{ borderBottom: i === sorted.length - 1 ? 'none' : '1px solid rgba(0,0,0,0.06)', cursor: 'pointer' }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = '#fafafa')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ padding: '11px 16px', fontWeight: 600, color: '#111', whiteSpace: 'nowrap' }}>{row.name}</td>
                    <td style={{ padding: '11px 16px' }}>
                      <StatusCell row={row} />
                    </td>
                    <td style={{ padding: '11px 16px' }}>
                      <TrendCell trend={row.trend} />
                    </td>
                    {/* Truncated to 2 lines rather than the full paragraph
                        (item 8) — long free text was competing with the
                        structured topic/severity/trend columns for
                        attention. The native `title` tooltip covers hover,
                        and the row is already a click target that opens
                        the full drawer (which shows teacherSummary in
                        full at the top) — so both affordances the task
                        called out ("click to see full, or a tooltip")
                        come for free from existing behavior. */}
                    <td style={{ padding: '11px 16px', color: '#555', maxWidth: 260 }}>
                      {row.teacherSummary ? (
                        <div
                          title={row.teacherSummary}
                          style={{
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            lineHeight: 1.4,
                          }}
                        >
                          {row.teacherSummary}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={{ padding: '11px 16px', color: '#999', whiteSpace: 'nowrap' }}>{relativeDay(row.lastMessageAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StudentDetailDrawer student={drawerStudent} onClose={() => setSelectedRow(null)} />
    </div>
  );
}
