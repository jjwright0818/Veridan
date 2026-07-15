'use client';

import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { api } from '@/lib/api';

// Outline.md Phase 4 item #24 — deliberately a thin slice ("a simple
// 'recurring struggles this week' surfacing"), not a full analytics
// dashboard. Two granularities, both pulled from chat_messages' per-turn
// topic/struggling/material tags (src/lib/llm/chat.ts) via
// src/lib/chat/insights.ts — no separate LLM call for this page itself.
interface MaterialStruggle {
  materialId: string;
  materialName: string;
  problemLabel: string | null;
  studentCount: number;
  lastSeen: string;
}
interface TopicStruggle {
  topic: string;
  studentCount: number;
  lastSeen: string;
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

export default function StruggleInsights({ classId }: { classId: string }) {
  const [materials, setMaterials] = useState<MaterialStruggle[] | null>(null);
  const [topics, setTopics] = useState<TopicStruggle[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ materials: MaterialStruggle[]; topics: TopicStruggle[] }>(`/api/classes/${classId}/struggles`).then(
      ({ data, error }) => {
        if (cancelled) return;
        if (error) setError(error);
        else {
          setMaterials(data?.materials ?? []);
          setTopics(data?.topics ?? []);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [classId]);

  if (error) {
    return <div style={{ padding: 32, color: '#dc2626', fontSize: 14 }}>{error}</div>;
  }
  if (materials === null || topics === null) {
    return <div style={{ padding: 32, color: '#bbb', fontSize: 14 }}>Loading…</div>;
  }
  if (materials.length === 0 && topics.length === 0) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#bbb', fontSize: 15 }}>
        No recurring struggles surfaced from student chats this week.
      </div>
    );
  }

  return (
    <div style={{ padding: '28px 32px', display: 'flex', flexDirection: 'column', gap: 28, overflowY: 'auto' }}>
      {materials.length > 0 && (
        <section>
          <h3 style={{ fontSize: 13, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 12 }}>
            Assignment-specific struggles
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {materials.map((m) => (
              <div
                key={`${m.materialId}-${m.problemLabel ?? ''}`}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '12px 14px',
                  background: '#fff',
                  border: '1px solid rgba(0,0,0,0.08)',
                  borderRadius: 10,
                }}
              >
                <AlertCircle size={16} color="#d97706" style={{ marginTop: 2, flexShrink: 0 }} />
                <div style={{ fontSize: 14, color: '#222', lineHeight: 1.5 }}>
                  <strong>{m.studentCount}</strong> {plural(m.studentCount)} were working through <strong>{m.materialName}</strong>
                  {m.problemLabel ? (
                    <>
                      {' '}and struggled on <strong>{m.problemLabel}</strong>
                    </>
                  ) : null}{' '}
                  <span style={{ color: '#aaa' }}>— {relativeDay(m.lastSeen)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {topics.length > 0 && (
        <section>
          <h3 style={{ fontSize: 13, fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 12 }}>
            Broader concept patterns
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {topics.map((t) => (
              <div
                key={t.topic}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '12px 14px',
                  background: '#fff',
                  border: '1px solid rgba(0,0,0,0.08)',
                  borderRadius: 10,
                }}
              >
                <AlertCircle size={16} color="#dc2626" style={{ marginTop: 2, flexShrink: 0 }} />
                <div style={{ fontSize: 14, color: '#222', lineHeight: 1.5 }}>
                  <strong>{t.topic}</strong> had a lot of mistakes among students{' '}
                  <span style={{ color: '#aaa' }}>
                    ({t.studentCount} {plural(t.studentCount)}, last seen {relativeDay(t.lastSeen)})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
