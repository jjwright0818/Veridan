'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronUp, LogOut, Settings } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

export default function TeacherBottomBar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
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
    <div
      style={{
        background: '#ebebeb',
        borderTop: '1px solid rgba(0,0,0,0.09)',
        flexShrink: 0,
        height: 52,
        display: 'flex',
        alignItems: 'center',
        padding: '0 20px',
      }}
    >
      <div ref={ref} style={{ position: 'relative' }}>
        <button
          onClick={() => setMenuOpen((o) => !o)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: menuOpen ? 'rgba(0,0,0,0.05)' : 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '5px 8px',
            borderRadius: 8,
          }}
        >
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              background: 'var(--acc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 10.5,
              fontWeight: 700,
              color: '#fff',
              letterSpacing: '0.03em',
              flexShrink: 0,
            }}
          >
            {initials}
          </div>
          <span style={{ fontSize: 13.5, fontWeight: 500, color: '#111' }}>{user.name}</span>
          <ChevronUp
            size={14}
            color="#888"
            style={{
              transform: menuOpen ? 'none' : 'rotate(180deg)',
              transition: 'transform 0.15s',
            }}
          />
        </button>

        {menuOpen && (
          <div
            style={{
              position: 'absolute',
              bottom: 'calc(100% + 6px)',
              left: 0,
              background: '#fff',
              border: '1px solid rgba(0,0,0,0.1)',
              borderRadius: 10,
              boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
              overflow: 'hidden',
              minWidth: 180,
              zIndex: 200,
            }}
          >
            <Link
              href="/settings"
              onClick={() => setMenuOpen(false)}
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
      </div>
    </div>
  );
}
