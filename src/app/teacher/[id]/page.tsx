'use client';

import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, LineChart, Loader2, MessageCircle, Settings, Upload, UserX, Users } from 'lucide-react';
import { useCourse, updateCourse, useRoster, removeStudent, type RosterEntry } from '@/lib/courses';
import { formatDate } from '@/lib/teacher-data';
import { useMaterials, uploadMaterial } from '@/lib/materials';
import { useClickOutside } from '@/lib/useClickOutside';
import AssignmentsTab from '@/components/teacher/AssignmentsTab';
import CourseSettingsModal from '@/components/teacher/CourseSettingsModal';
import TeacherBottomBar from '@/components/teacher/TeacherBottomBar';
import UploadModal from '@/components/teacher/UploadModal';

// 'chatbot' and 'dashboard' are navigation targets (src/app/teacher/[id]/chat/page.tsx,
// Step 3.13; src/app/teacher/[id]/dashboard/page.tsx, the engagement
// analytics dashboard), not in-page tabs — kept in this union only so
// TABS below can still render them with the same styling as the real tabs.
// The old standalone 'insights' tab (StruggleInsights.tsx) was removed —
// the engagement dashboard already showed everything it did plus more
// (per-student roster, donut/bar charts), and now also carries the one
// bit of unique detail Insights had (per-material struggle breakdown,
// see MaterialStruggles.tsx) — so "Dashboard" is where that content lives.
type Tab = 'assignments' | 'students' | 'dashboard' | 'chatbot';

const ROUTE_TABS: Set<Tab> = new Set(['dashboard', 'chatbot']);

const TABS: { id: Tab; label: string; Icon: React.FC<{ size?: number; strokeWidth?: number }> }[] = [
  { id: 'assignments', label: 'Assignments', Icon: BookOpen },
  { id: 'students', label: 'Students', Icon: Users },
  { id: 'dashboard', label: 'Dashboard', Icon: LineChart },
  { id: 'chatbot', label: 'Chatbot', Icon: MessageCircle },
];

function RosterRow({
  entry,
  isLast,
  confirming,
  onRequestRemove,
  onCancelRemove,
  onConfirmRemove,
}: {
  entry: RosterEntry;
  isLast: boolean;
  confirming: boolean;
  onRequestRemove: () => void;
  onCancelRemove: () => void;
  onConfirmRemove: () => void;
}) {
  const confirmRef = useRef<HTMLDivElement>(null);
  useClickOutside(confirmRef, onCancelRemove, confirming);

  const initials = entry.name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
  const isTeacher = entry.role === 'teacher';

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '13px 18px',
        borderBottom: isLast ? 'none' : '1px solid rgba(0,0,0,0.06)',
      }}
    >
      <div
        style={{
          width: 32,
          height: 32,
          borderRadius: '50%',
          background: '#d8d8d8',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 11,
          fontWeight: 600,
          color: '#555',
          flexShrink: 0,
        }}
      >
        {initials}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: '#111' }}>{entry.name}</span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: '2px 7px',
              borderRadius: 5,
              background: isTeacher ? 'rgba(91,78,245,0.1)' : 'rgba(0,0,0,0.05)',
              color: isTeacher ? 'var(--acc)' : '#888',
            }}
          >
            {isTeacher ? 'Teacher' : 'Student'}
          </span>
        </div>
        <div style={{ fontSize: 12.5, color: '#999' }}>{entry.email}</div>
      </div>

      {confirming ? (
        <div ref={confirmRef} style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{ fontSize: 12.5, color: '#333' }}>Remove this student?</span>
          <button
            onClick={onCancelRemove}
            style={{
              padding: '5px 11px',
              border: '1px solid rgba(0,0,0,0.14)',
              borderRadius: 6,
              fontSize: 12.5,
              background: '#fff',
              cursor: 'pointer',
              color: '#555',
            }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirmRemove}
            style={{
              padding: '5px 11px',
              border: 'none',
              borderRadius: 6,
              fontSize: 12.5,
              background: '#dc2626',
              color: '#fff',
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            Remove
          </button>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 12, color: '#bbb', flexShrink: 0 }}>
            Joined {formatDate(entry.joinedAt.slice(0, 10))}
          </div>
          {!isTeacher && (
            <button
              onClick={onRequestRemove}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: '#ccc',
                padding: 4,
                lineHeight: 0,
                flexShrink: 0,
              }}
              title="Remove student"
            >
              <UserX size={15} strokeWidth={1.75} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

export default function TeacherPage() {
  const params = useParams();
  const router = useRouter();
  const courseId = params.id as string;
  const { course, refresh } = useCourse(courseId);
  const { roster, loading: rosterLoading, refresh: refreshRoster } = useRoster(courseId);
  const { sections, refresh: refreshMaterials } = useMaterials(courseId);

  const [activeTab, setActiveTab] = useState<Tab>('assignments');
  const [customTypes, setCustomTypes] = useState<string[]>([]);
  // null = closed, 'global' = multi-file upload, sectionId = single-file for that section
  const [uploadTarget, setUploadTarget] = useState<null | 'global' | string>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmRemoveCode, setConfirmRemoveCode] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [dedupedFiles, setDedupedFiles] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  // Belt-and-suspenders alongside the tab buttons' onMouseEnter below:
  // warms both route destinations' JS/RSC payload as soon as the tab bar
  // is on screen, so even a click with no preceding hover (trackpad,
  // touch) still benefits.
  useEffect(() => {
    router.prefetch(`/teacher/${courseId}/dashboard`);
    router.prefetch(`/teacher/${courseId}/chat`);
  }, [router, courseId]);

  if (course === undefined) return null;

  if (!course || course.role !== 'teacher') {
    router.replace('/');
    return null;
  }

  async function handleSaveSettings(updated: { name: string; subject: string; startDate: string | null }) {
    const { error } = await updateCourse(courseId, updated);
    if (error) return error;
    await refresh();
    return null;
  }

  async function handleRemoveStudent(code: string) {
    await removeStudent(courseId, code);
    setConfirmRemoveCode(null);
    await refreshRoster();
  }

  async function handleUpload(files: File[]) {
    const targetSectionId = uploadTarget && uploadTarget !== 'global' ? uploadTarget : null;
    setUploadTarget(null);
    setUploadErrors([]);
    setDedupedFiles([]);
    setUploading(true);

    // Sequential, not Promise.all: several large base64-encoded files in
    // true parallel can strain the connection (this is what caused the
    // "fetch failed" error), and it also means a new section created for
    // file 1 is already in the DB by the time file 2 is classified — the
    // model can reuse it instead of every file in the batch independently
    // creating its own duplicate new section.
    const failures: { file: File; error: string }[] = [];
    const deduped: string[] = [];
    for (const file of files) {
      const { data, error } = await uploadMaterial(courseId, targetSectionId, file);
      if (error) failures.push({ file, error });
      else if (data?.deduped) deduped.push(file.name);
    }
    if (failures.length > 0) {
      setUploadErrors(failures.map((f) => `${f.file.name}: ${f.error}`));
    }
    if (deduped.length > 0) {
      setDedupedFiles(deduped);
    }
    await refreshMaterials();
    setUploading(false);
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        background: 'var(--app-bg)',
        overflow: 'hidden',
      }}
    >
      {/* Top bar */}
      <div
        style={{
          height: 54,
          display: 'flex',
          alignItems: 'center',
          padding: '0 24px',
          background: '#fff',
          borderBottom: '1px solid rgba(0,0,0,0.08)',
          flexShrink: 0,
          gap: 12,
        }}
      >
        <Link
          href="/"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 13.5,
            color: '#aaa',
            textDecoration: 'none',
            flexShrink: 0,
          }}
        >
          <ArrowLeft size={14} strokeWidth={2} />
          All courses
        </Link>

        <span style={{ color: '#ddd' }}>·</span>

        <span style={{ fontSize: 15.5, fontWeight: 700, color: '#111', flex: 1 }}>
          {course.title}
          <span style={{ color: '#bbb', fontWeight: 400, marginLeft: 6 }}>· {course.code}</span>
        </span>

        <button
          onClick={() => setSettingsOpen(true)}
          title="Course settings"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 34,
            height: 34,
            background: 'none',
            border: '1px solid rgba(0,0,0,0.13)',
            borderRadius: 9,
            cursor: 'pointer',
            color: '#888',
            flexShrink: 0,
          }}
        >
          <Settings size={15} strokeWidth={1.75} />
        </button>

        <button
          onClick={() => setUploadTarget('global')}
          disabled={uploading}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            padding: '8px 16px',
            background: uploading ? 'rgba(91,78,245,0.6)' : 'var(--acc)',
            color: '#fff',
            border: 'none',
            borderRadius: 9,
            fontSize: 13.5,
            fontWeight: 500,
            cursor: uploading ? 'default' : 'pointer',
            flexShrink: 0,
          }}
        >
          {uploading ? (
            <>
              <Loader2 size={14} strokeWidth={2} className="spin" />
              Processing…
            </>
          ) : (
            <>
              <Upload size={14} strokeWidth={2} />
              Upload course material
            </>
          )}
        </button>
      </div>

      {/* Tab bar (narrower) */}
      <div
        style={{
          height: 40,
          display: 'flex',
          alignItems: 'stretch',
          padding: '0 24px',
          background: '#fff',
          borderBottom: '1px solid rgba(0,0,0,0.08)',
          flexShrink: 0,
          gap: 2,
        }}
      >
        {TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          // 'dashboard'/'chatbot' are real routes (see ROUTE_TABS above),
          // not in-page tabs, so unlike a <Link> they get none of
          // next/link's default prefetch-on-viewport behavior — without
          // this they'd fetch their JS/RSC payload cold on click, on top
          // of the data-fetch gap useCourse's shared cache (courses.ts)
          // already closes. Prefetching on hover (the standard fallback
          // for router.push-driven nav per Next's docs) closes the rest.
          const routeHref = ROUTE_TABS.has(id) ? `/teacher/${courseId}/${id === 'chatbot' ? 'chat' : 'dashboard'}` : null;
          return (
            <button
              key={id}
              onMouseEnter={() => {
                if (routeHref) router.prefetch(routeHref);
              }}
              onClick={() => (routeHref ? router.push(routeHref) : setActiveTab(id))}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '0 14px',
                background: 'none',
                border: 'none',
                borderBottom: active ? '2px solid var(--acc)' : '2px solid transparent',
                cursor: 'pointer',
                fontSize: 13,
                color: active ? 'var(--acc)' : '#999',
                fontWeight: active ? 600 : 400,
                transition: 'color 0.1s',
              }}
            >
              <Icon size={13} strokeWidth={active ? 2.25 : 1.75} />
              {label}
            </button>
          );
        })}
      </div>

      {/* Upload errors */}
      {uploadErrors.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '10px 24px',
            background: '#fff5f5',
            borderBottom: '1px solid rgba(220,38,38,0.15)',
            flexShrink: 0,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {uploadErrors.map((msg, i) => (
              <span key={i} style={{ fontSize: 13, color: '#b91c1c' }}>
                {msg}
              </span>
            ))}
          </div>
          <button
            onClick={() => setUploadErrors([])}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b91c1c', fontSize: 13, fontWeight: 500 }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Deduped uploads — identical file already exists, skipped rather
          than reprocessed. Informational, not an error. */}
      {dedupedFiles.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '10px 24px',
            background: '#f8f9fb',
            borderBottom: '1px solid rgba(0,0,0,0.08)',
            flexShrink: 0,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {dedupedFiles.map((name, i) => (
              <span key={i} style={{ fontSize: 13, color: '#666' }}>
                {name}: already uploaded — skipped.
              </span>
            ))}
          </div>
          <button
            onClick={() => setDedupedFiles([])}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#666', fontSize: 13, fontWeight: 500 }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Scrollable content */}
      <div
        style={{
          flex: 1,
          overflow: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {activeTab === 'assignments' && (
          <AssignmentsTab
            sections={sections}
            refresh={refreshMaterials}
            customTypes={customTypes}
            onSetCustomTypes={setCustomTypes}
            onAddItem={(sectionId) => setUploadTarget(sectionId)}
            onOpenGlobalUpload={() => setUploadTarget('global')}
            uploading={uploading}
            courseId={courseId}
          />
        )}
        {activeTab === 'students' && (
          <div style={{ padding: '24px 32px' }}>
            {rosterLoading ? null : roster.filter((s) => s.role === 'student').length === 0 ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '80px 32px',
                  textAlign: 'center',
                }}
              >
                <Users size={30} color="#ccc" strokeWidth={1.5} />
                <div style={{ fontSize: 15, color: '#bbb' }}>No students enrolled yet</div>
                <div style={{ fontSize: 13, color: '#bbb' }}>
                  Share your course code{' '}
                  <strong style={{ color: 'var(--acc)' }}>{course.code}</strong> so students can
                  join.
                </div>
              </div>
            ) : (
              <div
                style={{
                  background: '#fff',
                  border: '1px solid rgba(0,0,0,0.09)',
                  borderRadius: 14,
                  overflow: 'hidden',
                }}
              >
                {roster.map((s, i) => (
                  <RosterRow
                    key={s.code || 'teacher'}
                    entry={s}
                    isLast={i === roster.length - 1}
                    confirming={confirmRemoveCode === s.code}
                    onRequestRemove={() => setConfirmRemoveCode(s.code)}
                    onCancelRemove={() => setConfirmRemoveCode(null)}
                    onConfirmRemove={() => handleRemoveStudent(s.code)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom profile bar */}
      <TeacherBottomBar />

      {/* Upload modal */}
      {uploadTarget !== null && (
        <UploadModal
          onClose={() => setUploadTarget(null)}
          onUpload={handleUpload}
          multiple={uploadTarget === 'global'}
        />
      )}

      {/* Course settings modal */}
      {settingsOpen && (
        <CourseSettingsModal
          courseName={course.title}
          courseCode={course.code}
          subject={course.subject}
          startDate={course.startDate}
          onClose={() => setSettingsOpen(false)}
          onSave={handleSaveSettings}
        />
      )}
    </div>
  );
}
