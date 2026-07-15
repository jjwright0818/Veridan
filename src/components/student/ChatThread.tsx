'use client';

import { useEffect, useRef } from 'react';
import { GraduationCap } from 'lucide-react';
import ChatMarkdown from './ChatMarkdown';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: 'notes-only';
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

  return (
    <div
      style={{
        flex: 1,
        overflow: 'auto',
        padding: '28px 32px',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
      }}
    >
      {messages.map((msg) => (
        <div key={msg.id}>
          {msg.role === 'user' ? (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <div
                style={{
                  background: 'var(--acc)',
                  color: '#fff',
                  borderRadius: '16px 16px 4px 16px',
                  padding: '10px 16px',
                  fontSize: 14.5,
                  lineHeight: 1.55,
                  maxWidth: 560,
                }}
              >
                {msg.content}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', maxWidth: 640 }}>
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
                  }}
                >
                  <ChatMarkdown content={msg.content} />
                </div>
              </div>
            </div>
          )}
        </div>
      ))}
      {pending && (
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', maxWidth: 640 }}>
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
              color: '#bbb',
            }}
          >
            Thinking…
          </div>
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
