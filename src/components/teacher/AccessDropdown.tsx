'use client';

import { useRef, useState } from 'react';
import { Check, ChevronDown, Eye } from 'lucide-react';
import type { Access } from '@/lib/materials';
import FloatingMenu from './FloatingMenu';

export const ACCESS_COLORS: Record<Access, { bg: string; text: string; border: string }> = {
  Students: { bg: '#f0fdf4', text: '#16a34a', border: 'rgba(22,163,74,0.25)' },
  'Bot only': { bg: '#fffbeb', text: '#b45309', border: 'rgba(180,83,9,0.25)' },
  Hidden: { bg: '#fef2f2', text: '#dc2626', border: 'rgba(220,38,38,0.25)' },
};

const OPTS: Access[] = ['Students', 'Bot only', 'Hidden'];

export default function AccessDropdown({
  value,
  onChange,
}: {
  value: Access;
  onChange: (v: Access) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const c = ACCESS_COLORS[value];

  return (
    <>
      <button
        ref={triggerRef}
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          padding: '4px 9px',
          border: `1px solid ${c.border}`,
          borderRadius: 6,
          background: c.bg,
          fontSize: 12.5,
          color: c.text,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          fontWeight: 500,
        }}
      >
        <Eye size={11} strokeWidth={2} />
        {value}
        <ChevronDown size={11} strokeWidth={2.5} />
      </button>

      <FloatingMenu triggerRef={triggerRef} open={open} onClose={() => setOpen(false)}>
        <div
          style={{
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.1)',
            borderRadius: 12,
            boxShadow: '0 4px 20px rgba(0,0,0,0.13)',
            overflow: 'hidden',
            minWidth: 155,
          }}
        >
          {OPTS.map((opt) => {
            const oc = ACCESS_COLORS[opt];
            return (
              <button
                key={opt}
                onClick={() => { onChange(opt); setOpen(false); }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 13px',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13.5,
                  color: '#222',
                  textAlign: 'left',
                  borderBottom: '1px solid rgba(0,0,0,0.04)',
                }}
              >
                <div
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: oc.text,
                    flexShrink: 0,
                  }}
                />
                <span style={{ flex: 1 }}>{opt}</span>
                {opt === value && <Check size={13} color="var(--acc)" strokeWidth={2.5} />}
              </button>
            );
          })}
        </div>
      </FloatingMenu>
    </>
  );
}
