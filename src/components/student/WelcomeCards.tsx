'use client';

import { useEffect, useState } from 'react';
import { ClipboardList, History, BookOpen, Compass, ChevronRight } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import type { Course } from '@/lib/courses';
import type { StarterTopicCard } from '@/lib/chat/starterTopics';

const ICON_BY_KIND: Record<StarterTopicCard['kind'], typeof ClipboardList> = {
  struggle: ClipboardList,
  continuation: History,
  recent: BookOpen,
  explore: Compass,
};

interface WelcomeCardsProps {
  course: Course;
  onCardClick: (prompt: string) => void;
}

export default function WelcomeCards({ course, onCardClick }: WelcomeCardsProps) {
  const { user } = useAuth();
  const [cards, setCards] = useState<StarterTopicCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api<{ cards: StarterTopicCard[] }>(`/api/classes/${course.id}/starter-topics`).then(({ data, error }) => {
      if (cancelled) return;
      if (error) console.error(`starter-topics failed for courseId=${course.id}:`, error);
      setCards(data?.cards ?? []);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [course.id]);

  // nickname (if the student set one in Settings) beats firstName, which
  // beats the legacy single-field `name` (split down to its first token
  // so a pre-name-split account never shows a full "First Last" here) —
  // never the derived firstName+lastName display name Sidebar.tsx uses,
  // and never a hardcoded value. Omitted entirely rather than risking
  // "Hi undefined" for the rare account with nothing set at all.
  const displayName = user?.nickname || user?.firstName || user?.name?.split(' ')[0] || null;
  const greeting = displayName ? `Hi ${displayName}` : 'Welcome back';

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
      <h1 style={{ fontSize: 38, fontWeight: 700, color: '#111', marginBottom: 8, lineHeight: 1.15 }}>{greeting}</h1>
      <p style={{ fontSize: 16, color: '#888', marginBottom: 28 }}>
        {loading || cards.length > 0
          ? 'What would you like to work on today?'
          : "Nothing's been posted for this class yet — once your teacher adds material, we'll suggest places to start."}
      </p>

      {/* Cards — real data only: 0-3 depending on what's actually available for this student, never padded */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 760 }}>
        {cards.map((card) => {
          const Icon = ICON_BY_KIND[card.kind];
          return (
            <button
              key={card.kind}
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
                <div style={{ fontSize: 15, fontWeight: 600, color: '#111', marginBottom: 3 }}>{card.title}</div>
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
