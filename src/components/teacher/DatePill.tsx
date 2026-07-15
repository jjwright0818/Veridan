'use client';

import { useRef, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import { formatDate } from '@/lib/teacher-data';
import FloatingMenu from './FloatingMenu';

function MiniCalendar({
  value,
  onChange,
  nullActionLabel,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  nullActionLabel: string;
}) {
  const seed = value
    ? (() => { const [y, m] = value.split('-').map(Number); return { y, m: m - 1 }; })()
    : { y: new Date().getFullYear(), m: new Date().getMonth() };

  const [viewYear, setViewYear] = useState(seed.y);
  const [viewMonth, setViewMonth] = useState(seed.m);

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const startDow = new Date(viewYear, viewMonth, 1).getDay();
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(
    new Date(viewYear, viewMonth, 1)
  );

  function prev() {
    if (viewMonth === 0) { setViewMonth(11); setViewYear((y) => y - 1); }
    else setViewMonth((m) => m - 1);
  }
  function next() {
    if (viewMonth === 11) { setViewMonth(0); setViewYear((y) => y + 1); }
    else setViewMonth((m) => m + 1);
  }

  function selectDay(d: number) {
    const p = (n: number) => String(n).padStart(2, '0');
    onChange(`${viewYear}-${p(viewMonth + 1)}-${p(d)}`);
  }

  function isSelected(d: number) {
    if (!value) return false;
    const [y, m, day] = value.split('-').map(Number);
    return y === viewYear && m - 1 === viewMonth && day === d;
  }

  return (
    <div style={{ padding: '12px 12px 0', width: 268 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
        }}
      >
        <button
          onClick={prev}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#aaa', padding: '2px 8px', fontSize: 16, lineHeight: 1 }}
        >
          ‹
        </button>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: '#111' }}>
          {monthLabel} {viewYear}
        </span>
        <button
          onClick={next}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#aaa', padding: '2px 8px', fontSize: 16, lineHeight: 1 }}
        >
          ›
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          textAlign: 'center',
          marginBottom: 2,
        }}
      >
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <div key={i} style={{ fontSize: 11, color: '#bbb', padding: '3px 0', fontWeight: 600 }}>
            {d}
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center' }}>
        {Array.from({ length: startDow }).map((_, i) => <div key={`e${i}`} />)}
        {Array.from({ length: daysInMonth }).map((_, i) => {
          const day = i + 1;
          const sel = isSelected(day);
          return (
            <button
              key={day}
              onClick={() => selectDay(day)}
              style={{
                width: 32,
                height: 32,
                margin: '1px auto',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 8,
                border: 'none',
                background: sel ? 'var(--acc)' : 'transparent',
                color: sel ? '#fff' : '#222',
                fontSize: 13,
                cursor: 'pointer',
                fontWeight: sel ? 600 : 400,
              }}
            >
              {day}
            </button>
          );
        })}
      </div>

      <div
        style={{ borderTop: '1px solid rgba(0,0,0,0.07)', margin: '10px 0 0', padding: '8px 0 10px' }}
      >
        <button
          onClick={() => onChange(null)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            color: 'var(--acc)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: 13,
          }}
        >
          <X size={13} strokeWidth={2.5} />
          {nullActionLabel}
        </button>
      </div>
    </div>
  );
}

export default function DatePill({
  label,
  value,
  onChange,
  nullLabel,
  nullActionLabel,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  nullLabel: string;
  nullActionLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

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
          border: '1px solid rgba(0,0,0,0.14)',
          borderRadius: 6,
          background: '#fff',
          fontSize: 12.5,
          color: '#555',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ color: '#bbb', fontSize: 11.5, fontWeight: 500, letterSpacing: '0.01em' }}>
          {label}
        </span>
        <Calendar size={11} color="#ccc" strokeWidth={2} />
        <span>{value ? formatDate(value) : nullLabel}</span>
        {value && (
          <span
            role="button"
            onClick={(e) => { e.stopPropagation(); onChange(null); setOpen(false); }}
            style={{ color: '#ccc', lineHeight: 0, display: 'flex', alignItems: 'center', cursor: 'pointer' }}
          >
            <X size={11} strokeWidth={2.5} />
          </span>
        )}
      </button>

      <FloatingMenu triggerRef={triggerRef} open={open} onClose={() => setOpen(false)}>
        <div
          style={{
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.1)',
            borderRadius: 12,
            boxShadow: '0 4px 20px rgba(0,0,0,0.13)',
            overflow: 'hidden',
          }}
        >
          <MiniCalendar
            value={value}
            onChange={(v) => { onChange(v); setOpen(false); }}
            nullActionLabel={nullActionLabel}
          />
        </div>
      </FloatingMenu>
    </>
  );
}
