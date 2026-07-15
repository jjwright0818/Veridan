'use client';

import { useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { DEFAULT_TYPES } from '@/lib/teacher-data';
import FloatingMenu from './FloatingMenu';

export default function TypeDropdown({
  value,
  onChange,
  customTypes,
  onAddType,
}: {
  value: string;
  onChange: (v: string) => void;
  customTypes: string[];
  onAddType: (t: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const allTypes = [...DEFAULT_TYPES, ...customTypes];

  function submit() {
    const t = draft.trim();
    if (t && !allTypes.includes(t)) {
      onAddType(t);
      onChange(t);
    } else if (t) {
      onChange(t);
    }
    setDraft('');
    setOpen(false);
  }

  return (
    <>
      <button
        ref={triggerRef}
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '4px 9px',
          border: '1px solid rgba(0,0,0,0.14)',
          borderRadius: 6,
          background: '#fff',
          fontSize: 12.5,
          color: '#555',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        {value}
        <ChevronDown size={11} strokeWidth={2.5} color="#aaa" />
      </button>

      <FloatingMenu triggerRef={triggerRef} open={open} onClose={() => setOpen(false)}>
        <div
          style={{
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.1)',
            borderRadius: 12,
            boxShadow: '0 4px 20px rgba(0,0,0,0.13)',
            width: 204,
            overflow: 'hidden',
          }}
        >
          <div style={{ maxHeight: 220, overflowY: 'auto' }}>
            {allTypes.map((t) => (
              <button
                key={t}
                onClick={() => { onChange(t); setOpen(false); }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '9px 12px',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13.5,
                  color: '#222',
                  textAlign: 'left',
                  borderBottom: '1px solid rgba(0,0,0,0.04)',
                }}
              >
                {t}
                {t === value && <Check size={13} color="var(--acc)" strokeWidth={2.5} />}
              </button>
            ))}
          </div>
          <div
            style={{
              borderTop: '1px solid rgba(0,0,0,0.08)',
              padding: '7px 9px',
              display: 'flex',
              gap: 6,
            }}
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
              placeholder="Add a type..."
              style={{
                flex: 1,
                border: '1px solid rgba(0,0,0,0.12)',
                borderRadius: 6,
                padding: '5px 8px',
                fontSize: 12.5,
                outline: 'none',
                color: '#333',
              }}
            />
            <button
              onClick={submit}
              style={{
                padding: '5px 10px',
                background: 'var(--acc)',
                color: '#fff',
                border: 'none',
                borderRadius: 6,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              +
            </button>
          </div>
        </div>
      </FloatingMenu>
    </>
  );
}
