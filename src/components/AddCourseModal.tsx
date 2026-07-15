'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { X, Info } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { createCourse, joinCourse } from '@/lib/courses';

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

type Tab = 'join' | 'create';

interface Props {
  onClose: () => void;
}

export default function AddCourseModal({ onClose }: Props) {
  const { user } = useAuth();
  const router = useRouter();
  const isEducator = user?.type === 'educator';

  const [tab, setTab] = useState<Tab>(isEducator ? 'create' : 'join');
  const [courseCode, setCourseCode] = useState('');
  const [courseName, setCourseName] = useState('');
  const [subject, setSubject] = useState('');
  const [showOtherTip, setShowOtherTip] = useState(false);
  const otherTipRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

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

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const { data, error: err } = await joinCourse(courseCode.trim());
    setSubmitting(false);
    if (err || !data) {
      setError(err || 'Something went wrong.');
      return;
    }
    onClose();
    router.push(`/course/${data.id}`);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const { data, error: err } = await createCourse(courseName.trim(), subject);
    setSubmitting(false);
    if (err || !data) {
      setError(err || 'Something went wrong.');
      return;
    }
    onClose();
    router.push(`/teacher/${data.id}`);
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
          maxWidth: 440,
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
            padding: '20px 24px 0',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: 17, fontWeight: 700, color: '#111' }}>Add a course</span>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#bbb', padding: 4, lineHeight: 0 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab row */}
        <div
          style={{
            display: 'flex',
            gap: 0,
            padding: '14px 24px 0',
            borderBottom: '1px solid rgba(0,0,0,0.08)',
          }}
        >
          {(['join', 'create'] as Tab[]).map((t) => {
            if (t === 'create' && !isEducator) return null;
            const active = tab === t;
            return (
              <button
                key={t}
                onClick={() => { setTab(t); setError(''); }}
                style={{
                  padding: '8px 16px',
                  background: 'none',
                  border: 'none',
                  borderBottom: active ? '2px solid var(--acc)' : '2px solid transparent',
                  cursor: 'pointer',
                  fontSize: 13.5,
                  color: active ? 'var(--acc)' : '#aaa',
                  fontWeight: active ? 600 : 400,
                  marginBottom: -1,
                }}
              >
                {t === 'join' ? 'Join a course' : 'Create a course'}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div style={{ padding: '24px 24px 28px' }}>
          {tab === 'join' && (
            <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
                  Course code
                </label>
                <input
                  type="text"
                  placeholder="e.g. MATH-4892"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  style={inputStyle}
                  autoFocus
                  onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
                />
                <p style={{ fontSize: 12, color: '#bbb', marginTop: 6, marginBottom: 0 }}>
                  Ask your teacher for the code to join their course.
                </p>
              </div>
              {error && (
                <p style={{ fontSize: 12.5, color: '#dc2626', margin: 0 }}>{error}</p>
              )}
              <button
                type="submit"
                disabled={!courseCode.trim() || submitting}
                style={{
                  padding: '11px',
                  background: courseCode.trim() && !submitting ? 'var(--acc)' : '#e8e8e8',
                  color: courseCode.trim() && !submitting ? '#fff' : '#bbb',
                  border: 'none',
                  borderRadius: 9,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: courseCode.trim() && !submitting ? 'pointer' : 'default',
                  transition: 'background 0.12s',
                }}
              >
                {submitting ? 'Joining…' : 'Join course'}
              </button>
            </form>
          )}

          {tab === 'create' && isEducator && (
            <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
                  Course name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Linear Algebra"
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  style={inputStyle}
                  autoFocus
                  onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12.5, fontWeight: 500, color: '#555', display: 'block', marginBottom: 6 }}>
                  Subject
                </label>
                <div style={{ position: 'relative' }}>
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    style={{
                      ...inputStyle,
                      appearance: 'none',
                      WebkitAppearance: 'none',
                      paddingRight: 32,
                      color: subject ? '#111' : '#bbb',
                      cursor: 'pointer',
                    }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.13)'; }}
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

                {/* "Other" info tip */}
                {subject === 'Other' && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, marginTop: 8 }}>
                    <Info size={13} color="#b45309" style={{ marginTop: 2, flexShrink: 0 }} />
                    <p style={{ fontSize: 12, color: '#b45309', margin: 0, lineHeight: 1.5 }}>
                      Choosing a custom subject reduces subject-specific AI tuning for your course materials. Your course will still work — the AI just won&apos;t have built-in knowledge about common conventions for this subject.
                    </p>
                  </div>
                )}
              </div>

              {error && (
                <p style={{ fontSize: 12.5, color: '#dc2626', margin: 0 }}>{error}</p>
              )}
              <button
                type="submit"
                disabled={!courseName.trim() || !subject || submitting}
                style={{
                  marginTop: 4,
                  padding: '11px',
                  background: courseName.trim() && subject && !submitting ? 'var(--acc)' : '#e8e8e8',
                  color: courseName.trim() && subject && !submitting ? '#fff' : '#bbb',
                  border: 'none',
                  borderRadius: 9,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: courseName.trim() && subject && !submitting ? 'pointer' : 'default',
                  transition: 'background 0.12s',
                }}
              >
                {submitting ? 'Creating…' : 'Create course'}
              </button>

              <p style={{ fontSize: 12, color: '#bbb', margin: 0, textAlign: 'center', lineHeight: 1.5 }}>
                Creating a course starts a free trial. You&apos;ll be asked about billing once you invite students.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
