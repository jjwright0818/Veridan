'use client';

import { GraduationCap, BookOpen, Users, BarChart2 } from 'lucide-react';

const navItems = [
  { id: 'assignments', label: 'Assignments', icon: BookOpen },
  { id: 'students', label: 'Students', icon: Users },
  { id: 'insights', label: 'Insights', icon: BarChart2 },
];

interface ConsoleHeaderProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
}

export default function ConsoleHeader({ activeTab, onTabChange }: ConsoleHeaderProps) {
  return (
    <div
      style={{
        background: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
      }}
    >
      {/* Top row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '14px 24px 0',
        }}
      >
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            background: 'var(--acc)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <GraduationCap size={16} color="white" />
        </div>
        <div>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>
            Calculus I — Section 3
          </div>
          <div style={{ fontSize: 12, color: 'var(--text3)' }}>Teacher console</div>
        </div>
      </div>

      {/* Nav tabs */}
      <div style={{ display: 'flex', gap: 2, padding: '8px 20px 0' }}>
        {navItems.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => onTabChange(id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 14px',
              borderRadius: '8px 8px 0 0',
              border: 'none',
              background: activeTab === id ? 'var(--app-bg)' : 'transparent',
              color: activeTab === id ? 'var(--acc)' : 'var(--text3)',
              fontSize: 13.5,
              fontWeight: activeTab === id ? 600 : 400,
              cursor: 'pointer',
              borderBottom: activeTab === id ? '2px solid var(--acc)' : '2px solid transparent',
            }}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
