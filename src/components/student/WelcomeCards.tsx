'use client';

import { ClipboardList, History, BookOpen, ChevronRight } from 'lucide-react';
import type { Course } from '@/lib/courses';

const cards = [
  {
    icon: ClipboardList,
    title: 'Get started on your next assignment',
    subtitle: 'Problem Set 4: Eigenvalues · due Thursday · not started',
    prompt: 'Help me get started on Problem Set 4 about eigenvalues',
  },
  {
    icon: History,
    title: 'Pick up where you left off',
    subtitle: 'Review: diagonalization · last studied 2 days ago',
    prompt: 'Can we pick up where I left off with diagonalization?',
  },
  {
    icon: BookOpen,
    title: "Go over today's class",
    subtitle: 'Eigenvectors & eigenspaces · posted today',
    prompt: "Can you walk me through today's class on eigenvectors and eigenspaces?",
  },
];

interface WelcomeCardsProps {
  course: Course;
  onCardClick: (prompt: string) => void;
}

export default function WelcomeCards({ course, onCardClick }: WelcomeCardsProps) {
  return (
    <div
      style={{
        flex: 1,
        overflow: 'auto',
        padding: '48px 32px 24px',
        display: 'flex',
        flexDirection: 'column',
        gap: 0,
      }}
    >
      {/* Greeting */}
      <h1 style={{ fontSize: 38, fontWeight: 700, color: '#111', marginBottom: 8, lineHeight: 1.15 }}>
        Hi John
      </h1>
      <p style={{ fontSize: 16, color: '#888', marginBottom: 28 }}>
        What would you like to work on today?
      </p>

      {/* Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 760 }}>
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              onClick={() => onCardClick(card.prompt)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                padding: '16px 20px',
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.09)',
                borderRadius: 12,
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'box-shadow 0.12s',
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.boxShadow = '0 2px 12px rgba(0,0,0,0.07)';
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.boxShadow = 'none';
              }}
            >
              {/* Icon */}
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  background: 'var(--acc-light)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Icon size={19} color="var(--acc)" strokeWidth={1.75} />
              </div>

              {/* Text */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: '#111', marginBottom: 3 }}>
                  {card.title}
                </div>
                <div style={{ fontSize: 13, color: '#999' }}>{card.subtitle}</div>
              </div>

              {/* Arrow */}
              <ChevronRight size={18} color="#ccc" strokeWidth={2} style={{ flexShrink: 0 }} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
