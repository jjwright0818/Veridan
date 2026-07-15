'use client';

import { HelpCircle } from 'lucide-react';

interface HowToUseProps {
  onBack: () => void;
}

export default function HowToUse({ onBack }: HowToUseProps) {
  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '40px 32px',
        gap: 20,
        textAlign: 'center',
      }}
    >
      {/* Icon */}
      <div
        style={{
          width: 64,
          height: 64,
          borderRadius: 18,
          background: 'var(--acc-light)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <HelpCircle size={30} color="var(--acc)" strokeWidth={1.75} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 400 }}>
        <h2 style={{ fontSize: 26, fontWeight: 700, color: '#111' }}>How to use Tutor</h2>
        <p style={{ fontSize: 15, color: '#888', lineHeight: 1.6 }}>
          A walkthrough of what this tool is and how to get the most out of your tutor will live
          here.
        </p>
      </div>

      <button
        onClick={onBack}
        style={{
          marginTop: 4,
          padding: '11px 28px',
          borderRadius: 12,
          border: 'none',
          background: 'var(--acc)',
          color: '#fff',
          fontSize: 14.5,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        Back to Tutor
      </button>
    </div>
  );
}
