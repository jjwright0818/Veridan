'use client';

import { useEffect, useRef, useState } from 'react';
import { GraduationCap, Paperclip } from 'lucide-react';
import ChatMarkdown from './ChatMarkdown';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: 'notes-only';
  // True only for the assistant message that just arrived from a live
  // send (set once, by ChatPage, when it's pushed) — never set on
  // messages loaded from session history, which should render instantly
  // rather than re-type themselves every time a past chat is reopened.
  animate?: boolean;
  // Display labels only (a course section title, material names, an ad
  // hoc file name) — set by ChatPage from what Composer actually sent
  // with this specific turn, so a student can tell what was in context
  // for a given question without it being tracked server-side. Client-
  // state only: reopening a past chat later won't show these, since
  // nothing about attachments is persisted per-message today.
  attachments?: string[];
}

// The API still returns one full block, not a token stream (see
// src/app/api/chat/route.ts — every path is a single NextResponse.json).
// This simulates the reveal purely client-side once the whole reply is
// already in hand: cosmetic, not a latency improvement. Keyed by the
// caller on msg.id so this mounts once per message and won't restart on
// unrelated re-renders.
const TYPE_CHARS_PER_TICK = 3;
const TYPE_TICK_MS = 12;

function TypedMarkdown({ content, onTick }: { content: string; onTick: () => void }) {
  const [shown, setShown] = useState('');

  useEffect(() => {
    let i = 0;
    const interval = setInterval(() => {
      i = Math.min(content.length, i + TYPE_CHARS_PER_TICK);
      setShown(content.slice(0, i));
      onTick();
      if (i >= content.length) clearInterval(interval);
    }, TYPE_TICK_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content]);

  return <ChatMarkdown content={shown} />;
}

interface ChatThreadProps {
  messages: Message[];
  pending?: boolean;
}

export default function ChatThread({ messages, pending }: ChatThreadProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, pending]);

  // "auto" (instant), not "smooth" — called on every reveal tick during
  // typing, and a smooth-scroll animation fighting a running interval
  // looks worse than no animation at all.
  function scrollDuringTyping() {
    bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }

  return (
    <div
      style={{
        flex: 1,
        overflow: 'auto',
        padding: '28px 32px',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
        // Anchors messages to the bottom of the scroll area instead of
        // the top — without this, a short conversation leaves its
        // messages stranded at the top with a big empty gap above the
        // composer. Once content overflows, this has no effect and
        // normal top-down scrolling takes over.
        justifyContent: 'flex-end',
        minHeight: '100%',
      }}
    >
      {messages.map((msg) => (
        <div key={msg.id}>
          {msg.role === 'user' ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
              {msg.attachments && msg.attachments.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, maxWidth: 680 }}>
                  {msg.attachments.map((name, i) => (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        background: 'rgba(0,0,0,0.05)',
                        color: '#666',
                        borderRadius: 6,
                        padding: '3px 9px',
                        fontSize: 12,
                        fontWeight: 500,
                        maxWidth: '100%',
                        overflow: 'hidden',
                      }}
                    >
                      <Paperclip size={11} strokeWidth={2} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                    </div>
                  ))}
                </div>
              )}
              <div
                style={{
                  background: 'var(--acc)',
                  color: '#fff',
                  borderRadius: '16px 16px 4px 16px',
                  padding: '10px 16px',
                  fontSize: 14.5,
                  lineHeight: 1.55,
                  maxWidth: 680,
                  overflowWrap: 'break-word',
                  wordBreak: 'break-word',
                }}
              >
                {msg.content}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', maxWidth: 760 }}>
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  background: 'var(--acc)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: 2,
                }}
              >
                <GraduationCap size={15} color="white" strokeWidth={2} />
              </div>
              <div>
                {msg.mode === 'notes-only' && (
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: '#aaa',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      marginBottom: 6,
                    }}
                  >
                    Source passages · notes only
                  </div>
                )}
                <div
                  style={{
                    background: '#fff',
                    border: '1px solid rgba(0,0,0,0.09)',
                    borderRadius: '4px 16px 16px 16px',
                    padding: '12px 16px',
                    fontSize: 14.5,
                    lineHeight: 1.6,
                    color: '#111',
                    overflowWrap: 'break-word',
                    wordBreak: 'break-word',
                    minWidth: 0,
                  }}
                >
                  {msg.animate ? (
                    <TypedMarkdown content={msg.content} onTick={scrollDuringTyping} />
                  ) : (
                    <ChatMarkdown content={msg.content} />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ))}
      {pending && (
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', maxWidth: 760 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: 'var(--acc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              marginTop: 2,
            }}
          >
            <GraduationCap size={15} color="white" strokeWidth={2} />
          </div>
          <div
            style={{
              background: '#fff',
              border: '1px solid rgba(0,0,0,0.09)',
              borderRadius: '4px 16px 16px 16px',
              padding: '12px 16px',
              fontSize: 14.5,
            }}
          >
            <span className="thinking-shimmer">Thinking…</span>
          </div>
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
