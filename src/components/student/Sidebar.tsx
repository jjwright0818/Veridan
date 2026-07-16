'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GraduationCap, ChevronUp, ChevronDown, LogOut, Settings } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import ChatHistoryPanel, { type Chat } from './ChatHistoryPanel';

interface SidebarProps {
  activeChat?: string;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onHowToUse: () => void;
  chats?: Chat[];
}

export default function Sidebar({
  activeChat,
  onNewChat,
  onSelectChat,
  onHowToUse,
  chats,
}: SidebarProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!user) return null;

  const initials = user.name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  async function handleSignOut() {
    await logout();
    router.replace('/login');
  }

  return (
    <aside
      style={{
        width: 280,
        minWidth: 280,
        height: '100%',
        background: '#ebebeb',
        borderRight: '1px solid rgba(0,0,0,0.08)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Logo */}
      <div
        style={{
          padding: '24px 20px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div
          style={{
            width: 40,
            height: 40,
            borderRadius: 10,
            background: 'var(--acc)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <GraduationCap size={20} color="white" strokeWidth={2} />
        </div>
        <span style={{ fontSize: 20, fontWeight: 700, color: '#111' }}>Veridan</span>
      </div>

      {/* New chat + recent chats + help — shared with the teacher's
          "try it as a student" chatbot tab, see ChatHistoryPanel. */}
      <div style={{ flex: 1, minHeight: 0 }}>
        <ChatHistoryPanel
          activeChat={activeChat}
          onNewChat={onNewChat}
          onSelectChat={onSelectChat}
          onHowToUse={onHowToUse}
          chats={chats}
        />
      </div>

      {/* Bottom */}
      <div style={{ borderTop: '1px solid rgba(0,0,0,0.08)', padding: '8px 8px 12px' }}>
        {/* Profile row with popup menu */}
        <div ref={profileRef} style={{ position: 'relative' }}>
          {/* Profile popup menu */}
          {profileOpen && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 6px)',
                left: 0,
                right: 0,
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.1)',
                borderRadius: 10,
                boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
                overflow: 'hidden',
                zIndex: 200,
              }}
            >
              <Link
                href="/settings"
                onClick={() => setProfileOpen(false)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 14px',
                  fontSize: 13.5,
                  color: '#111',
                  textDecoration: 'none',
                  borderBottom: '1px solid rgba(0,0,0,0.05)',
                }}
              >
                <Settings size={15} color="#888" strokeWidth={1.75} />
                Settings
              </Link>
              <button
                onClick={handleSignOut}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 14px',
                  fontSize: 13.5,
                  color: '#c0392b',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <LogOut size={15} strokeWidth={1.75} />
                Sign out
              </button>
            </div>
          )}

          <button
            onClick={() => setProfileOpen((o) => !o)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 12px',
              borderRadius: 8,
              border: 'none',
              background: profileOpen ? 'rgba(0,0,0,0.04)' : 'transparent',
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: '#d8d8d8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 10.5,
                fontWeight: 600,
                color: '#555',
                flexShrink: 0,
                letterSpacing: '0.02em',
              }}
            >
              {initials}
            </div>
            <span style={{ fontSize: 13.5, color: '#111', fontWeight: 500, flex: 1, textAlign: 'left' }}>
              {user.name}
            </span>
            {profileOpen ? (
              <ChevronDown size={14} color="#999" />
            ) : (
              <ChevronUp size={14} color="#999" />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
