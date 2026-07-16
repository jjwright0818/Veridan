'use client';

import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

const SUBJECTS = [
  'Mathematics',
  'Science',
  'English / Language Arts',
  'History & Social Studies',
  'Computer Science',
  'Foreign Language',
  'Arts & Music',
  'Physical Education',
  'Other',
];

interface Props {
  courseName: string;
  courseCode: string;
  subject: string;
  startDate: string | null;
  onClose: () => void;
  onSave: (updated: { name: string; subject: string; startDate: string | null }) => Promise<string | null>;
}

export default function CourseSettingsModal({ courseName, courseCode, subject, startDate, onClose, onSave }: Props) {
  const [name, setName] = useState(courseName);
  const [sub, setSub] = useState(subject);
  const [start, setStart] = useState(startDate ?? '');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleCopyCode() {
    await navigator.clipboard.writeText(courseCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 12px',
    border: '1px solid rgba(0,0,0,0.13)',
    borderRadius: 9,
    fontSize: 14,
    color: '#111',
    outline: 'none',
    boxSizing: 'border-box',
    background: '#fff',
  };

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const err = await onSave({ name, subject: sub, startDate: start || null });
    setSubmitting(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 500,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#fff',
          borderRadius: 18,
          width: '100%',
          maxWidth: 420,
          margin: '0 20px',
          boxShadow: '0 8px 40px rgba(0,0,0,0.14)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '20px 24px 16px',
            borderBottom: '1px solid rgba(0,0,0,0.07)',
          }}
        >
          <span style={{ fontSize: 17, fontWeight: 700, color: '#111' }}>Course settings</span>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#bbb', padding: 4, lineHeight: 0 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSave} style={{ padding: '20px 24px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
              Course name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={inputStyle}
              autoFocus
              onFocus={(el) => { el.currentTarget.style.borderColor = 'var(--acc)'; }}
              onBlur={(el) => { el.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
            />
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
              Course code
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div
                style={{
                  ...inputStyle,
                  flex: 1,
                  background: '#f7f7f7',
                  color: '#555',
                  fontWeight: 600,
                  letterSpacing: '0.02em',
                }}
              >
                {courseCode}
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                title="Copy course code"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 38,
                  height: 38,
                  flexShrink: 0,
                  border: '1px solid rgba(0,0,0,0.13)',
                  borderRadius: 9,
                  background: '#fff',
                  color: copied ? '#2b8a5f' : '#888',
                  cursor: 'pointer',
                }}
              >
                {copied ? <Check size={15} strokeWidth={2} /> : <Copy size={15} strokeWidth={1.75} />}
              </button>
            </div>
            <p style={{ fontSize: 12, color: '#bbb', marginTop: 5, marginBottom: 0 }}>
              Students use this code to find and join your course.
            </p>
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
              Subject
            </label>
            <div style={{ position: 'relative' }}>
              <select
                value={sub}
                onChange={(e) => setSub(e.target.value)}
                style={{
                  ...inputStyle,
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  paddingRight: 32,
                  cursor: 'pointer',
                }}
                onFocus={(el) => { el.currentTarget.style.borderColor = 'var(--acc)'; }}
                onBlur={(el) => { el.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
              >
                <option value="" disabled>Select a subject</option>
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <div
                style={{
                  position: 'absolute',
                  right: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  pointerEvents: 'none',
                  color: '#bbb',
                  fontSize: 11,
                }}
              >
                ▾
              </div>
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
              Term start date <span style={{ color: '#bbb', fontWeight: 400 }}>(optional)</span>
            </label>
            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              style={inputStyle}
              onFocus={(el) => { el.currentTarget.style.borderColor = 'var(--acc)'; }}
              onBlur={(el) => { el.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
            />
            <p style={{ fontSize: 12, color: '#bbb', marginTop: 5, marginBottom: 0 }}>
              The first day of class. Stored for future use in resolving relative dates (like
              &quot;due at the end of week 2&quot;) in uploaded materials — not applied
              automatically yet.
            </p>
          </div>

          {error && (
            <p style={{ fontSize: 12.5, color: '#dc2626', margin: 0 }}>{error}</p>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                padding: '10px',
                background: '#f2f2f2',
                color: '#555',
                border: 'none',
                borderRadius: 9,
                fontSize: 14,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || submitting}
              style={{
                flex: 1,
                padding: '10px',
                background: name.trim() && !submitting ? 'var(--acc)' : '#e8e8e8',
                color: name.trim() && !submitting ? '#fff' : '#bbb',
                border: 'none',
                borderRadius: 9,
                fontSize: 14,
                fontWeight: 600,
                cursor: name.trim() && !submitting ? 'pointer' : 'default',
              }}
            >
              {submitting ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
