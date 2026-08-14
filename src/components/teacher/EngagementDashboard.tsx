'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api } from '@/lib/api';
import DistressBanner from '@/components/teacher/DistressBanner';
import StruggleDonutChart, { type DonutSlice } from '@/components/teacher/StruggleDonutChart';
import EngagementRoster, { type RosterEngagementRow } from '@/components/teacher/EngagementRoster';
import StruggleHeatmap from '@/components/teacher/StruggleHeatmap';
import MaterialStruggles from '@/components/teacher/MaterialStruggles';
import { SEVERITY_COLOR, SEVERITY_LABEL, SEVERITY_RANK, ONTRACK_COLOR, INACTIVE_COLOR, TREND_COLOR, TREND_LABEL } from '@/components/teacher/engagementColors';

interface TopicReach {
  topic: string;
  studentCount: number;
}

interface ClassEngagementSnapshot {
  students: RosterEngagementRow[];
  pieSlices: { label: string; count: number }[];
  topicReach: TopicReach[];
  topStruggleTopic: string | null;
  severityFacets: { severity: 'mild' | 'moderate' | 'severe'; studentCount: number }[];
  trendFacets: { trend: 'new' | 'persisting' | 'improving'; studentCount: number }[];
}

function toggleInSet<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

const SEVERITY_ORDER: Array<'severe' | 'moderate' | 'mild'> = ['severe', 'moderate', 'mild'];

// Readability pass item 1 — "severity drives color everywhere, not
// topic." Previously this donut grouped students by their primary
// struggle's TOPIC (chain rule = blue, quotient rule = orange), while the
// heatmap/roster colored by SEVERITY — the same topic could read as two
// different colors depending on which widget you looked at. Now the
// donut groups by the same thing it's colored by: each student's primary
// struggle's SEVERITY (severe/moderate/mild), plus "On track" and
// "Inactive" as their own status buckets. Topic is still available —
// it's what the caption line below the chart names — just never a
// color-coder here. Built client-side from `students` (every field it
// needs — status, primarySeverity — is already on that row) rather than
// from the server's topic-grouped `pieSlices`, so no backend change was
// needed for this recolor.
function buildSeveritySlices(students: RosterEngagementRow[]): DonutSlice[] {
  const counts: Record<'severe' | 'moderate' | 'mild', number> = { severe: 0, moderate: 0, mild: 0 };
  let onTrack = 0;
  let inactive = 0;
  for (const s of students) {
    if (s.status === 'inactive') inactive += 1;
    else if (s.status === 'onpar') onTrack += 1;
    else counts[s.primarySeverity ?? 'mild'] += 1;
  }
  const slices: DonutSlice[] = [];
  for (const sev of SEVERITY_ORDER) {
    if (counts[sev] > 0) slices.push({ label: SEVERITY_LABEL[sev], count: counts[sev], color: SEVERITY_COLOR[sev] });
  }
  if (onTrack > 0) slices.push({ label: 'On track', count: onTrack, color: ONTRACK_COLOR });
  if (inactive > 0) slices.push({ label: 'Inactive', count: inactive, color: INACTIVE_COLOR });
  return slices;
}

// Deterministic template sentence (item 7 of the original overhaul, now
// the "start here" headline per this readability pass's item 4) — built
// entirely from aggregates already computed for the charts, no LLM call.
// Only ever looks at the class's #1 topic by reach (topicReach[0]), same
// source the donut's own caption line already reads from, so the two
// headline claims on this page can never disagree. Returns structured
// pieces rather than a flat string so the render can give the topic its
// own visual weight (accent color) instead of just a <strong>.
type Summary = { kind: 'topic'; topic: string; count: number; total: number; parts: string[] } | { kind: 'empty'; message: string };

function buildSummary(data: ClassEngagementSnapshot): Summary {
  const total = data.students.length;
  if (total === 0) return { kind: 'empty', message: 'No students on this roster yet.' };
  const top = data.topicReach[0];
  if (!top) return { kind: 'empty', message: 'No struggles flagged class-wide right now — nice work.' };

  let newCount = 0;
  let persistingCount = 0;
  let improvingCount = 0;
  for (const s of data.students) {
    const matches = s.struggles.filter((st) => st.confidence !== 'low' && st.topic === top.topic);
    if (matches.length === 0) continue;
    const worst = [...matches].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])[0];
    if (worst.trend === 'new') newCount += 1;
    else if (worst.trend === 'persisting') persistingCount += 1;
    else improvingCount += 1;
  }

  const parts: string[] = [];
  if (newCount > 0) parts.push(`${newCount} newly flagged`);
  if (persistingCount > 0) parts.push(`${persistingCount} stuck since last week`);
  if (improvingCount > 0) parts.push(`${improvingCount} improving`);

  return { kind: 'topic', topic: top.topic, count: top.studentCount, total, parts };
}

// Alert-fatigue cap: the top 3-5 highest-priority flags, not a
// comprehensive digest. Reuses each row's own priorityScore (trend +
// severity, computed server-side in memory.ts) — the exact same ranking
// that drives the roster's default sort — so this list and "sort the
// roster by priority" always agree on what counts as most urgent.
const NEEDS_ATTENTION_CAP = 5;

function buildNeedsAttention(data: ClassEngagementSnapshot): RosterEngagementRow[] {
  return data.students
    .filter((s) => s.status === 'struggling')
    .sort((a, b) => b.priorityScore - a.priorityScore || a.name.localeCompare(b.name))
    .slice(0, NEEDS_ATTENTION_CAP);
}

export default function EngagementDashboard({ classId }: { classId: string }) {
  const [data, setData] = useState<ClassEngagementSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedTopics, setSelectedTopics] = useState<Set<string>>(new Set());
  const [selectedSeverities, setSelectedSeverities] = useState<Set<string>>(new Set());
  const [selectedTrends, setSelectedTrends] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    api<ClassEngagementSnapshot>(`/api/classes/${classId}/dashboard`).then(({ data, error }) => {
      if (cancelled) return;
      if (error) setError(error);
      else setData(data);
    });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  const donutSlices: DonutSlice[] = useMemo(() => buildSeveritySlices(data?.students ?? []), [data]);

  const topEntry = data?.topicReach[0] ?? null;
  const summary = useMemo(() => (data ? buildSummary(data) : null), [data]);
  const needsAttention = useMemo(() => (data ? buildNeedsAttention(data) : []), [data]);

  const onToggleTopic = (topic: string) => setSelectedTopics((prev) => toggleInSet(prev, topic));
  const onToggleSeverity = (severity: string) => setSelectedSeverities((prev) => toggleInSet(prev, severity));

  if (error) {
    return <div style={{ padding: 32, color: '#dc2626', fontSize: 14 }}>{error}</div>;
  }
  if (!data) {
    return <div style={{ padding: 32, color: '#bbb', fontSize: 14 }}>Loading…</div>;
  }

  return (
    <div style={{ padding: '20px 32px 28px', display: 'flex', flexDirection: 'column', gap: 28, overflowY: 'auto' }}>
      {/* Real-time student-safety banner — sits above everything else on
          this page, deliberately. Self-fetches and renders nothing when
          there's no unresolved confirmed flag for this class, so it's
          always safe to mount unconditionally here (same pattern as
          MaterialStruggles below). */}
      <DistressBanner classId={classId} />

      {/* "Start here" block (item 4) — the class-wide summary sentence is
          the first thing a teacher should read, so it gets real
          typographic weight (not body-text size) and sits right at the
          top of the page, with the capped needs-attention list directly
          beneath it as one cohesive unit rather than a separate card. */}
      <section
        style={{
          background: '#fff',
          border: '1px solid rgba(0,0,0,0.09)',
          borderRadius: 14,
          padding: '20px 22px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div style={{ fontSize: 19, fontWeight: 600, color: '#111', lineHeight: 1.45 }}>
          {summary?.kind === 'topic' ? (
            <>
              Most students this week are struggling with{' '}
              <strong style={{ color: 'var(--acc)', fontWeight: 700 }}>{summary.topic}</strong>{' '}
              <span style={{ fontWeight: 400, color: '#999', fontSize: 16 }}>
                ({summary.count} of {summary.total})
              </span>
              {summary.parts.length > 0 ? (
                <span style={{ fontWeight: 400, fontSize: 16, color: '#444' }}> — {summary.parts.join(', ')}.</span>
              ) : (
                '.'
              )}
            </>
          ) : (
            <span style={{ fontWeight: 600 }}>{summary?.message}</span>
          )}
        </div>

        {needsAttention.length > 0 ? (
          <div style={{ borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              <AlertTriangle size={13} strokeWidth={2.5} />
              Needs attention
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {needsAttention.map((row) => (
                <div key={row.ownerCode} style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13.5, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: '#111' }}>{row.name}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#555' }}>
                    <span
                      style={{ width: 7, height: 7, borderRadius: '50%', background: SEVERITY_COLOR[row.primarySeverity ?? 'mild'], flexShrink: 0 }}
                    />
                    {row.primaryTopic}
                    <span style={{ fontSize: 11.5, color: '#999' }}>· {SEVERITY_LABEL[row.primarySeverity ?? 'mild']}</span>
                  </span>
                  {/* Trend gets its OWN color axis (item 3) — this used to
                      render with the SEVERITY color but the TREND label,
                      so "Improving" and "Persisting" were indistinguishable
                      whenever severity happened to be the same (both showed
                      the same amber badge). Severity now has its own dot
                      above; this badge is trend-only, colored from
                      TREND_COLOR. */}
                  {row.trend ? (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: TREND_COLOR[row.trend].text,
                        background: TREND_COLOR[row.trend].bg,
                        borderRadius: 20,
                        padding: '2px 8px',
                      }}
                    >
                      {TREND_LABEL[row.trend]}
                    </span>
                  ) : null}
                  {row.primaryEvidenceNote ? <span style={{ color: '#aaa', fontSize: 12.5 }}>{row.primaryEvidenceNote}</span> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* Severity breakdown (item 1) — hugs its own content instead of
          stretching to fill the row (item 5): the donut's rendered size
          is fixed regardless of class size (same ring geometry whether
          there are 5 students or 30), so letting it size to content
          rather than flex-growing avoids a huge card with a small chart
          floating in the middle of empty space when the roster is small,
          while still looking intentional — not undersized — for a full
          class. The old paired bar chart (TopicReachChart) was removed
          entirely (item 2): once the heatmap below exists, topic reach is
          already visible as "how many colored cells sit in a column",
          which also shows per-student severity — strictly more than the
          bar chart's plain count ever did. */}
      <section
        style={{
          alignSelf: 'flex-start',
          width: 'fit-content',
          maxWidth: '100%',
          background: '#fff',
          border: '1px solid rgba(0,0,0,0.09)',
          borderRadius: 14,
          padding: '20px 24px 24px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
        }}
      >
        <h3 style={{ fontSize: 13, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', alignSelf: 'flex-start' }}>
          Struggle severity across the class
        </h3>
        <StruggleDonutChart slices={donutSlices} />
        <div style={{ fontSize: 13.5, color: '#444', textAlign: 'center', borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 12, width: '100%' }}>
          {topEntry ? (
            <>
              Class-wide, the most students are struggling with{' '}
              <strong style={{ color: '#111' }}>{topEntry.topic}</strong>{' '}
              <span style={{ color: '#999' }}>
                ({topEntry.studentCount} student{topEntry.studentCount === 1 ? '' : 's'})
              </span>
            </>
          ) : (
            <span style={{ color: '#bbb' }}>No struggles recorded yet — nothing to flag class-wide.</span>
          )}
        </div>
      </section>

      <section>
        <h3 style={{ fontSize: 13, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 12 }}>
          Topic × student map
        </h3>
        {/* Card hugs the grid's own content width (item 5) rather than
            stretching to the page's full width — with 2 topics x 5
            students that grid is a few hundred px wide at most, and a
            full-width card around it read as broken/unfinished. At the
            other end (a real 25-30 student class with 6-8 topics), the
            grid is capped at MAX_COLUMNS=8 columns and still comes out
            narrower than most page widths, so the same fit-content rule
            keeps working — maxWidth: 100% plus the heatmap's own internal
            overflow-x:auto is the fallback for anything narrower than
            that. */}
        <div style={{ width: 'fit-content', maxWidth: '100%', background: '#fff', border: '1px solid rgba(0,0,0,0.09)', borderRadius: 14, padding: '20px 20px 18px' }}>
          <StruggleHeatmap students={data.students} topics={data.topicReach} />
        </div>
      </section>

      {/* Former standalone "Insights" tab's one bit of unique detail — a
          per-material/per-problem breakdown — merged in here rather than
          kept as a separate tab (see StruggleInsights.tsx removal). It
          self-fetches and renders nothing when empty, so it's safe to
          always mount. */}
      <MaterialStruggles classId={classId} />

      <section>
        <h3 style={{ fontSize: 13, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 12 }}>Roster</h3>
        <EngagementRoster
          rows={data.students}
          topicFacets={data.topicReach.map((t) => ({ value: t.topic, studentCount: t.studentCount }))}
          severityFacets={data.severityFacets.map((f) => ({ value: f.severity, studentCount: f.studentCount }))}
          trendFacets={data.trendFacets.map((f) => ({ value: f.trend, studentCount: f.studentCount }))}
          selectedTopics={selectedTopics}
          selectedSeverities={selectedSeverities}
          selectedTrends={selectedTrends}
          onToggleTopic={onToggleTopic}
          onToggleSeverity={onToggleSeverity}
          onToggleTrend={(t) => setSelectedTrends((prev) => toggleInSet(prev, t))}
          onClearFilters={() => {
            setSelectedTopics(new Set());
            setSelectedSeverities(new Set());
            setSelectedTrends(new Set());
          }}
        />
      </section>
    </div>
  );
}
