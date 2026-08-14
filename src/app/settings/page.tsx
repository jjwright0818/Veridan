'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, GraduationCap, User, Palette, Check } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { validateNameFields } from '@/lib/identity/name-filter';
import { applyTheme, DEFAULT_ACCENT } from '@/lib/theme';

// Presets, not a free-form color input — keeps the accent always
// legible against the app's fixed light-mode surface colors (see
// src/lib/theme.ts; dark mode isn't implemented, so this doesn't need
// to account for it).
const ACCENT_OPTIONS = [
  { label: 'Rose', value: '#e8637a' },
  { label: 'Indigo', value: '#5b4ef5' },
  { label: 'Blue', value: '#2563eb' },
  { label: 'Teal', value: '#0d9488' },
  { label: 'Green', value: '#16a34a' },
  { label: 'Amber', value: '#d97706' },
  { label: 'Coral', value: '#e11d48' },
  { label: 'Pink', value: '#db2777' },
];

export default function SettingsPage() {
  const router = useRouter();
  const { user, updateProfile } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [nickname, setNickname] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [accent, setAccent] = useState(DEFAULT_ACCENT);

  useEffect(() => {
    if (!user) return;
    setFirstName(user.firstName ?? '');
    setLastName(user.lastName ?? '');
    setNickname(user.nickname ?? '');
  }, [user]);

  useEffect(() => {
    setAccent(localStorage.getItem('accent') ?? DEFAULT_ACCENT);
  }, []);

  if (!user) return null;

  async function handleSaveName() {
    const error = validateNameFields({ firstName, lastName, nickname });
    if (error) {
      setNameError(error);
      return;
    }
    setNameError(null);
    setSaving(true);
    const result = await updateProfile({ firstName: firstName.trim(), lastName: lastName.trim(), nickname: nickname.trim() });
    setSaving(false);
    if (result.error) {
      setNameError(result.error);
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  function handleSelectAccent(color: string) {
    setAccent(color);
    localStorage.setItem('accent', color);
    applyTheme(document.documentElement, color, false);
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--app-bg)' }}>
      {/* Header */}
      <header
        style={{
          height: 60,
          display: 'flex',
          alignItems: 'center',
          padding: '0 32px',
          borderBottom: '1px solid rgba(0,0,0,0.08)',
          background: '#fff',
          position: 'sticky',
          top: 0,
          zIndex: 50,
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: 'var(--acc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <GraduationCap size={18} color="white" strokeWidth={2} />
          </div>
          <span style={{ fontSize: 18, fontWeight: 700, color: '#111' }}>Veridan</span>
        </div>

        <div style={{ width: 1, height: 24, background: 'rgba(0,0,0,0.1)' }} />

        <button
          onClick={() => router.back()}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13.5,
            color: '#888',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
          }}
        >
          <ArrowLeft size={14} strokeWidth={2} />
          Back
        </button>
      </header>

      {/* Content */}
      <main style={{ maxWidth: 640, margin: '0 auto', padding: '40px 32px' }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#111', marginBottom: 28 }}>Settings</h1>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Account */}
          <div style={{ background: '#fff', border: '1px solid rgba(0,0,0,0.09)', borderRadius: 14, overflow: 'hidden' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '12px 18px',
                borderBottom: '1px solid rgba(0,0,0,0.07)',
              }}
            >
              <User size={15} color="var(--acc)" strokeWidth={1.75} />
              <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#999' }}>
                Account
              </span>
            </div>

            <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12.5, color: '#888', fontWeight: 500, display: 'block', marginBottom: 6 }}>
                    First name
                  </label>
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12.5, color: '#888', fontWeight: 500, display: 'block', marginBottom: 6 }}>
                    Last name
                  </label>
                  <input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: 12.5, color: '#888', fontWeight: 500, display: 'block', marginBottom: 6 }}>
                  Preferred nickname <span style={{ fontWeight: 400, color: '#bbb' }}>(optional)</span>
                </label>
                <input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="What should the tutor call you?"
                  style={inputStyle}
                />
              </div>

              {nameError && <div style={{ fontSize: 12.5, color: '#dc2626' }}>{nameError}</div>}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12.5, color: '#bbb' }}>{user.email}</span>
                <button
                  onClick={handleSaveName}
                  disabled={saving}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 16px',
                    background: saving ? 'rgba(91,78,245,0.6)' : 'var(--acc)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: saving ? 'default' : 'pointer',
                  }}
                >
                  {saved ? <Check size={14} strokeWidth={2.5} /> : null}
                  {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
                </button>
              </div>
            </div>
          </div>

          {/* Appearance */}
          <div style={{ background: '#fff', border: '1px solid rgba(0,0,0,0.09)', borderRadius: 14, overflow: 'hidden' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '12px 18px',
                borderBottom: '1px solid rgba(0,0,0,0.07)',
              }}
            >
              <Palette size={15} color="var(--acc)" strokeWidth={1.75} />
              <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#999' }}>
                Appearance
              </span>
            </div>

            <div style={{ padding: '18px' }}>
              <label style={{ fontSize: 12.5, color: '#888', fontWeight: 500, display: 'block', marginBottom: 10 }}>
                Accent color
              </label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {ACCENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => handleSelectAccent(opt.value)}
                    title={opt.label}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: opt.value,
                      border: accent === opt.value ? '2px solid #111' : '2px solid transparent',
                      outline: accent === opt.value ? '2px solid #fff' : 'none',
                      outlineOffset: -4,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {accent === opt.value && <Check size={15} color="#fff" strokeWidth={3} />}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 12, color: '#bbb', marginTop: 12, marginBottom: 0 }}>
                Dark mode isn&apos;t available yet.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  fontSize: 14,
  color: '#111',
  border: '1px solid rgba(0,0,0,0.12)',
  borderRadius: 9,
  padding: '9px 12px',
  outline: 'none',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
};
