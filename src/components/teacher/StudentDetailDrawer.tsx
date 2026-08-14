'use client';

import { X } from 'lucide-react';
import { SEVERITY_COLOR, SEVERITY_LABEL, TREND_COLOR, TREND_LABEL } from './engagementColors';

export interface DrawerStruggle {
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

export interface DrawerStudent {
  ownerCode: string;
  name: string;
  teacherSummary: string | null;
  lastMessageAt: string | null;
  struggles: DrawerStruggle[];
}

const CONFIDENCE_LABEL: Record<string, string> = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

// Two rendering styles, matched to the two color axes on this dashboard
// (item 1/3 of the readability pass): a solid-fill pill for severity
// (attention-grabbing, "how bad"), and a softer tinted pill for trend
// (informational, "which direction") — so the two are never confused
// with each other even before reading the label, which is always shown
// either way.
function Badge({ children, color, muted }: { children: React.ReactNode; color?: string; muted?: boolean }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 11.5,
        fontWeight: 700,
        padding: '3px 8px',
        borderRadius: 20,
        color: muted ? '#888' : color ? '#fff' : '#444',
        background: muted ? '#f0efec' : color ? color : '#eee',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

function TrendBadge({ trend }: { trend: 'new' | 'persisting' | 'improving' }) {
  const { text, bg } = TREND_COLOR[trend];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: 11.5,
        fontWeight: 700,
        padding: '3px 8px',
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

// Full per-student struggle drill-down (dashboard overhaul item 2) — a
// centered modal, not a side-sliding drawer (an earlier pass tried the
// drawer; the founder asked for it centered instead, same content).
// Every struggle in the student's FULL struggles[] is shown here,
// low-confidence included (the aggregate roster/charts deliberately
// exclude those — see memory.ts's qualifyingStruggles — but this
// drill-down view is the one place that must never hide them, per the
// explainability requirement).
export default function StudentDetailDrawer({ student, onClose }: { student: DrawerStudent | null; onClose: () => void }) {
  if (!student) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.35)',
        zIndex: 600,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#fff',
          width: '100%',
          maxWidth: 520,
          maxHeight: '85vh',
          borderRadius: 16,
          boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            padding: '20px 22px',
            borderBottom: '1px solid rgba(0,0,0,0.08)',
            flexShrink: 0,
          }}
        >
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: '#111' }}>{student.name}</div>
            {student.teacherSummary ? (
              <div style={{ fontSize: 13, color: '#666', marginTop: 6, lineHeight: 1.5, maxWidth: 380 }}>{student.teacherSummary}</div>
            ) : null}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#888', padding: 4, flexShrink: 0 }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 22px 28px' }}>
          <h4 style={{ fontSize: 12, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 12 }}>
            {student.struggles.length === 0
              ? 'No struggles on record'
              : `Struggles on record (${student.struggles.length})`}
          </h4>

          {student.struggles.length === 0 ? (
            <div style={{ fontSize: 13.5, color: '#bbb' }}>Nothing flagged for this student — on track or not enough data yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {student.struggles.map((s, i) => (
                <div
                  key={`${s.topic}-${i}`}
                  style={{
                    border: '1px solid rgba(0,0,0,0.09)',
                    borderRadius: 12,
                    padding: '14px 16px',
                    background: '#fafafa',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: '#111' }}>{s.topic}</div>
                    <Badge color={SEVERITY_COLOR[s.severity]}>{SEVERITY_LABEL[s.severity]}</Badge>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    <TrendBadge trend={s.trend} />
                    <Badge muted={s.confidence !== 'low'} color={s.confidence === 'low' ? '#898781' : undefined}>
                      {CONFIDENCE_LABEL[s.confidence]}
                    </Badge>
                  </div>

                  {s.evidenceNote ? (
                    <div
                      style={{
                        fontSize: 13,
                        color: '#333',
                        lineHeight: 1.55,
                        background: '#fff',
                        border: '1px solid rgba(0,0,0,0.06)',
                        borderRadius: 8,
                        padding: '9px 11px',
                        marginBottom: 10,
                      }}
                    >
                      <span style={{ color: '#999', fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        Evidence
                      </span>
                      <div style={{ marginTop: 3 }}>{s.evidenceNote}</div>
                    </div>
                  ) : null}

                  {s.materialName || s.problemLabel ? (
                    <div style={{ fontSize: 12.5, color: '#666', marginBottom: 8 }}>
                      Linked to <strong style={{ color: '#333' }}>{s.materialName ?? 'a material'}</strong>
                      {s.problemLabel ? (
                        <>
                          {' '}
                          — <strong style={{ color: '#333' }}>{s.problemLabel}</strong>
                        </>
                      ) : null}
                    </div>
                  ) : null}

                  <div style={{ fontSize: 11.5, color: '#999' }}>
                    First observed {s.firstObserved || '—'} · Last observed {s.lastObserved || '—'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
