'use client';

import { useEffect, useState } from 'react';
import { AlertOctagon, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';

// Real-time student-safety banner (AUDIT.md gap: this codebase had zero
// crisis/distress handling anywhere before this feature). Sits at the
// very top of the teacher dashboard, genuinely conditional: self-fetches
// unresolved, confirmed flags for this class and renders nothing at all
// when there are none — never a static fixture. See
// src/app/api/classes/[id]/distress-flags/route.ts (GET) and .../resolve
// (POST) for the two endpoints this drives, and src/lib/chat/distress.ts
// for the underlying getUnresolvedDistressFlags/resolveDistressFlag.

interface DistressFlag {
  id: string;
  studentName: string;
  source: string;
  triggerExcerpt: string | null;
  reasoning: string | null;
  createdAt: string;
}

const SOURCE_LABEL: Record<string, string> = {
  keyword: 'Flagged phrase detected',
  model_clear: 'Flagged by the tutor',
  model_ambiguous_confirmed: 'Flagged after a closer look',
  nightly: "Flagged from yesterday's full conversation",
};

export default function DistressBanner({ classId }: { classId: string }) {
  const [flags, setFlags] = useState<DistressFlag[] | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ flags: DistressFlag[] }>(`/api/classes/${classId}/distress-flags`).then(({ data }) => {
      if (!cancelled && data) setFlags(data.flags);
    });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  if (!flags || flags.length === 0) return null;

  const handleResolve = async (flagId: string) => {
    setResolvingId(flagId);
    const { error } = await api(`/api/classes/${classId}/distress-flags/${flagId}/resolve`, { method: 'POST' });
    setResolvingId(null);
    // Optimistically drop it either way once the request settles
    // successfully — a failed resolve leaves the flag in place (and
    // visible) rather than silently disappearing, so a teacher can retry.
    if (!error) setFlags((prev) => (prev ?? []).filter((f) => f.id !== flagId));
  };

  return (
    <section
      style={{
        background: '#fef2f2',
        border: '1px solid #fecaca',
        borderRadius: 14,
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: '#991b1b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        <AlertOctagon size={16} strokeWidth={2.5} />
        {flags.length === 1 ? 'Student safety flag' : `${flags.length} student safety flags`} — needs your attention
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {flags.map((flag) => (
          <div
            key={flag.id}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
              background: '#fff',
              border: '1px solid #fecaca',
              borderRadius: 10,
              padding: '10px 14px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 220 }}>
              <span style={{ fontWeight: 700, color: '#111', fontSize: 14 }}>{flag.studentName}</span>
              <span style={{ fontSize: 12.5, color: '#991b1b' }}>{SOURCE_LABEL[flag.source] ?? flag.source}</span>
              {flag.reasoning ? <span style={{ fontSize: 12.5, color: '#666' }}>{flag.reasoning}</span> : null}
              <span style={{ fontSize: 11.5, color: '#aaa' }}>{new Date(flag.createdAt).toLocaleString()}</span>
            </div>
            <button
              type="button"
              onClick={() => handleResolve(flag.id)}
              disabled={resolvingId === flag.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: '#991b1b',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                padding: '7px 14px',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: resolvingId === flag.id ? 'default' : 'pointer',
                opacity: resolvingId === flag.id ? 0.6 : 1,
                flexShrink: 0,
              }}
            >
              {resolvingId === flag.id ? <Loader2 size={13} className="spin" /> : null}
              Mark as handled
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
