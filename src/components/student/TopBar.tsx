'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { Course } from '@/lib/courses';

interface TopBarProps {
  course: Course;
  // Overridden by the teacher's chat page (ChatPage's backHref/backLabel)
  // to point at the teacher dashboard instead of "All courses" — the
  // student chat leaves both unset and gets the original behavior.
  backHref?: string;
  backLabel?: string;
}

export default function TopBar({ course, backHref, backLabel }: TopBarProps) {
  return (
    <div
      style={{
        height: 56,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        padding: '0 24px',
        borderBottom: '1px solid rgba(0,0,0,0.08)',
        background: 'var(--app-bg)',
      }}
    >
      <Link
        href={backHref ?? '/'}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 13.5,
          color: '#888',
          textDecoration: 'none',
        }}
      >
        <ArrowLeft size={14} strokeWidth={2} />
        {backLabel ?? 'All courses'}
      </Link>

      <div style={{ flex: 1 }} />

      <span style={{ fontSize: 14, fontWeight: 500, color: '#333' }}>
        {course.title} · {course.code}
      </span>
    </div>
  );
}
