'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, GraduationCap } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

type Mode = 'login' | 'signup';

export default function LoginPage() {
  const { user, login, signup } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');

  // Form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accessKey, setAccessKey] = useState('');
  const [tosAccepted, setTosAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user) router.replace('/');
  }, [user, router]);

  function switchMode(m: Mode) {
    setMode(m);
    setError('');
    setNotice('');
    setName('');
    setEmail('');
    setPassword('');
    setAccessKey('');
    setTosAccepted(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!email.trim() || !password.trim()) {
      setError('Please fill in all fields.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (mode === 'signup' && !accessKey.trim()) {
      setError('Please enter your access code.');
      return;
    }
    if (mode === 'signup' && !tosAccepted) {
      setError('Please accept the Terms of Service to continue.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);

    if (mode === 'signup') {
      const { error, pendingConfirmation } = await signup(
        email.trim(),
        password,
        name.trim(),
        accessKey.trim(),
        tosAccepted
      );
      setSubmitting(false);
      if (error) {
        setError(error);
        return;
      }
      if (pendingConfirmation) {
        setNotice('Check your email to confirm your account, then sign in.');
        switchMode('login');
        return;
      }
      router.replace('/');
      return;
    }

    const { error } = await login(email.trim(), password);
    setSubmitting(false);
    if (error) {
      setError(error);
      return;
    }
    router.replace('/');
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '11px 13px',
    border: '1px solid rgba(0,0,0,0.13)',
    borderRadius: 9,
    fontSize: 14,
    color: '#111',
    outline: 'none',
    boxSizing: 'border-box',
    background: '#fff',
    transition: 'border-color 0.12s',
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--app-bg)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top bar */}
      <header
        style={{
          height: 58,
          display: 'flex',
          alignItems: 'center',
          padding: '0 28px',
          background: '#fff',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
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
            <GraduationCap size={18} color="#fff" strokeWidth={2} />
          </div>
          <span style={{ fontSize: 17, fontWeight: 700, color: '#111' }}>Veridan</span>
        </div>
      </header>

      {/* Center content */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 20px',
        }}
      >
        {/* Card */}
        <div
          style={{
            width: '100%',
            maxWidth: 420,
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.09)',
            borderRadius: 18,
            boxShadow: '0 4px 24px rgba(0,0,0,0.07)',
            padding: '32px 32px 28px',
          }}
        >
          {/* Title */}
          <div style={{ marginBottom: 24 }}>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: '#111', margin: 0, marginBottom: 5 }}>
              {mode === 'login' ? 'Welcome back' : 'Create your account'}
            </h1>
            <p style={{ fontSize: 13.5, color: '#aaa', margin: 0 }}>
              {mode === 'login'
                ? 'Sign in to continue to Veridan'
                : 'It\'s free to get started'}
            </p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            {mode === 'signup' && (
              <div>
                <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
                  Full name
                </label>
                <input
                  type="text"
                  placeholder="Jane Smith"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  style={inputStyle}
                  onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
                />
              </div>
            )}

            <div>
              <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
                Email address
              </label>
              <input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                style={inputStyle}
                onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
              />
            </div>

            <div>
              <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : '••••••••'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  style={{ ...inputStyle, paddingRight: 42 }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  style={{
                    position: 'absolute',
                    right: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#bbb',
                    padding: 0,
                    lineHeight: 0,
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div>
                <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
                  Access code
                </label>
                <input
                  type="text"
                  placeholder="Provided by your school"
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                  autoComplete="off"
                  style={inputStyle}
                  onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
                />
              </div>
            )}

            {/* Institution notice on signup */}
            {mode === 'signup' && (
              <p style={{ fontSize: 12, color: '#bbb', margin: 0, lineHeight: 1.55 }}>
                Signing up with an institutional email? Your access level is automatically
                configured based on your institution&apos;s agreement.
              </p>
            )}

            {/* ToS acceptance — required, unchecked by default. Opens in a new
                tab so the in-progress signup form (name/email/password/access
                code already typed) isn't lost. */}
            {mode === 'signup' && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 9,
                  fontSize: 12.5,
                  color: '#555',
                  lineHeight: 1.5,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={tosAccepted}
                  onChange={(e) => setTosAccepted(e.target.checked)}
                  required
                  style={{ marginTop: 2, width: 15, height: 15, flexShrink: 0, cursor: 'pointer' }}
                />
                <span>
                  I have read and agree to the{' '}
                  <a
                    href="/terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--acc)', fontWeight: 600 }}
                  >
                    Terms of Service
                  </a>
                  .
                </span>
              </label>
            )}

            {notice && (
              <p style={{ fontSize: 13, color: '#2b8a5f', margin: 0 }}>{notice}</p>
            )}

            {error && (
              <p style={{ fontSize: 13, color: '#dc2626', margin: 0 }}>{error}</p>
            )}

            <button
              type="submit"
              disabled={submitting || (mode === 'signup' && !tosAccepted)}
              style={{
                marginTop: 4,
                width: '100%',
                padding: '11px',
                background:
                  submitting || (mode === 'signup' && !tosAccepted)
                    ? 'rgba(91,78,245,0.6)'
                    : 'var(--acc)',
                color: '#fff',
                border: 'none',
                borderRadius: 9,
                fontSize: 14.5,
                fontWeight: 600,
                cursor: submitting || (mode === 'signup' && !tosAccepted) ? 'default' : 'pointer',
                transition: 'background 0.12s',
              }}
            >
              {submitting
                ? mode === 'login' ? 'Signing in…' : 'Creating account…'
                : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          {/* Mode toggle */}
          <div style={{ marginTop: 20, textAlign: 'center', fontSize: 13.5, color: '#999' }}>
            {mode === 'login' ? (
              <>
                Don&apos;t have an account?{' '}
                <button
                  onClick={() => switchMode('signup')}
                  style={{ color: 'var(--acc)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 13.5 }}
                >
                  Sign up
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  onClick={() => switchMode('login')}
                  style={{ color: 'var(--acc)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 13.5 }}
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>

        {/* Info links */}
        <div style={{ marginTop: 20, display: 'flex', gap: 20 }}>
          <Link
            href="/about"
            style={{
              fontSize: 12.5,
              color: '#999',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 0,
              textDecoration: 'none',
            }}
          >
            What is Veridan?
          </Link>
          <a
            href="mailto:support@veridan.org"
            style={{
              fontSize: 12.5,
              color: '#999',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 0,
              textDecoration: 'none',
            }}
          >
            Contact support
          </a>
        </div>
      </div>
    </div>
  );
}
