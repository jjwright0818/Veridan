'use client';

import { Plus, HelpCircle } from 'lucide-react';

export interface Chat {
  id: string;
  title: string;
}

export const DEMO_CHATS: Chat[] = [
  { id: '1', title: 'Eigenvalues of a 2×2 matrix' },
  { id: '2', title: 'Diagonalization criteria' },
  { id: '3', title: 'Week 3 problem set walkthr...' },
];

interface ChatHistoryPanelProps {
  activeChat?: string;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onHowToUse: () => void;
  chats?: Chat[];
}

// New-chat button + recent-chat list + help entry point — shared between
// the full student sidebar (Sidebar.tsx, which adds its own logo/profile
// chrome around this) and the teacher's "try it as a student" chatbot
// tab, so the two actually stay visually identical by construction
// rather than by copy-pasting the same JSX into both places.
export default function ChatHistoryPanel({
  activeChat,
  onNewChat,
  onSelectChat,
  onHowToUse,
  chats = DEMO_CHATS,
}: ChatHistoryPanelProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* New chat */}
      <div style={{ padding: '16px 16px 20px' }}>
        <button
          onClick={onNewChat}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 16px',
            borderRadius: 10,
            border: '1px solid rgba(0,0,0,0.13)',
            background: '#fff',
            color: '#111',
            fontSize: 14,
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          <Plus size={16} strokeWidth={2.5} />
          New chat
        </button>
      </div>

      {/* Recent */}
      <div style={{ flex: 1, overflow: 'auto', padding: '0 8px' }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.07em',
            color: '#aaa',
            padding: '0 8px 8px',
            textTransform: 'uppercase',
          }}
        >
          Recent
        </div>
        {chats.map((chat) => (
          <button
            key={chat.id}
            onClick={() => onSelectChat(chat.id)}
            style={{
              width: '100%',
              display: 'block',
              padding: '9px 12px',
              borderRadius: 8,
              border: 'none',
              background: activeChat === chat.id ? '#fff' : 'transparent',
              color: activeChat === chat.id ? '#111' : '#666',
              fontWeight: activeChat === chat.id ? 500 : 400,
              fontSize: 13.5,
              textAlign: 'left',
              cursor: 'pointer',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {chat.title}
          </button>
        ))}
      </div>

      {/* Help */}
      <div style={{ borderTop: '1px solid rgba(0,0,0,0.08)', padding: '8px 8px 12px' }}>
        <button
          onClick={onHowToUse}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 12px',
            borderRadius: 8,
            border: 'none',
            background: 'transparent',
            color: '#666',
            fontSize: 13.5,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <HelpCircle size={16} color="#999" strokeWidth={1.75} />
          How to use Veridan
        </button>
      </div>
    </div>
  );
}
