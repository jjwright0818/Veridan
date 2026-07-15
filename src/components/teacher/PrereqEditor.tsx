'use client';

import { useRef, useState } from 'react';
import { Link2, X } from 'lucide-react';
import type { TeacherSection } from '@/lib/materials';
import FloatingMenu from './FloatingMenu';

export default function PrereqEditor({
  sectionId,
  prerequisites,
  allSections,
  onChange,
}: {
  sectionId: string;
  prerequisites: string[];
  allSections: TeacherSection[];
  onChange: (p: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const others = allSections.filter((s) => s.id !== sectionId);

  function toggle(id: string) {
    onChange(
      prerequisites.includes(id)
        ? prerequisites.filter((p) => p !== id)
        : [...prerequisites, id]
    );
  }

  const prereqData = prerequisites
    .map((id) => ({ id, title: allSections.find((s) => s.id === id)?.title }))
    .filter((x): x is { id: string; title: string } => Boolean(x.title));

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '9px 16px',
        borderTop: '1px solid rgba(0,0,0,0.06)',
        flexWrap: 'wrap',
        minHeight: 40,
      }}
    >
      <Link2 size={13} color="#ccc" strokeWidth={2} />
      <span style={{ fontSize: 12.5, color: '#bbb', fontWeight: 500 }}>Prerequisites</span>

      {prereqData.length === 0 ? (
        <span style={{ fontSize: 12.5, color: '#ccc' }}>None</span>
      ) : (
        prereqData.map(({ id, title }) => (
          <span
            key={id}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 8px 2px 9px',
              background: 'rgba(91,78,245,0.08)',
              borderRadius: 5,
              fontSize: 12,
              color: 'var(--acc)',
              fontWeight: 500,
            }}
          >
            {title}
            <button
              onClick={() => toggle(id)}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--acc)',
                padding: 0,
                lineHeight: 0,
                opacity: 0.7,
              }}
            >
              <X size={10} strokeWidth={2.5} />
            </button>
          </span>
        ))
      )}

      <div style={{ flex: 1 }} />

      <button
        ref={editRef}
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '3px 10px',
          border: '1px solid rgba(91,78,245,0.3)',
          borderRadius: 6,
          background: 'transparent',
          fontSize: 12.5,
          color: 'var(--acc)',
          cursor: 'pointer',
          fontWeight: 500,
        }}
      >
        Edit
      </button>

      <FloatingMenu
        triggerRef={editRef}
        open={open}
        onClose={() => setOpen(false)}
        align="right"
        autoFlip
      >
        <div
          style={{
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.1)',
            borderRadius: 12,
            boxShadow: '0 4px 20px rgba(0,0,0,0.13)',
            width: 264,
            overflow: 'hidden',
          }}
        >
          <div style={{ maxHeight: 220, overflowY: 'auto' }}>
            {others.length === 0 ? (
              <div style={{ padding: '13px', color: '#ccc', fontSize: 13 }}>
                No other sections yet.
              </div>
            ) : (
              others.map((s) => (
                <label
                  key={s.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 13px',
                    cursor: 'pointer',
                    borderBottom: '1px solid rgba(0,0,0,0.04)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={prerequisites.includes(s.id)}
                    onChange={() => toggle(s.id)}
                    style={{ accentColor: 'var(--acc)', width: 15, height: 15, flexShrink: 0 }}
                  />
                  <span style={{ fontSize: 13.5, color: '#333' }}>{s.title}</span>
                </label>
              ))
            )}
          </div>
          <div style={{ padding: '7px 13px', borderTop: '1px solid rgba(0,0,0,0.06)' }}>
            <button
              onClick={() => onChange([])}
              style={{
                fontSize: 12.5,
                color: '#bbb',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              Clear all
            </button>
          </div>
        </div>
      </FloatingMenu>
    </div>
  );
}
