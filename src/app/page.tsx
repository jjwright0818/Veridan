'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GraduationCap, Plus, BookOpen, ChevronRight, Settings, LogOut } from 'lucide-react';
import { useMyCourses, prefetchCourse, type Course } from '@/lib/courses';
import { useAuth } from '@/context/AuthContext';
import AddCourseModal from '@/components/AddCourseModal';

const CARD_COLORS = ['#5b4ef5', '#e05b3a', '#2b8a5f', '#c0631a', '#1a7bb8', '#7a3fbf'];

function CourseGroup({
  label,
  courses,
  onOpen,
  onHover,
}: {
  label: string;
  courses: Course[];
  onOpen: (id: string) => void;
  // These cards are a div+onClick (not <Link>) since the whole card —
  // not just some text — needs to be clickable, so none of next/link's
  // default prefetch-on-viewport behavior applies here. This is the
  // very first click a user makes each session, landing on
  // /teacher/[id] or /course/[id], both of which immediately call
  // useCourse for this same id — so warming both the route's JS and the
  // course-data cache (src/lib/courses.ts) on hover means that first
  // click is as warm as any subsequent in-app nav.
  onHover: (course: Course) => void;
}) {
  if (courses.length === 0) return null;

  return (
    <div style={{ marginBottom: 32 }}>
      <div
        style={{
          fontSize: 12.5,
          fontWeight: 600,
          color: '#999',
          paddingBottom: 10,
          marginBottom: 14,
          borderBottom: '1px solid rgba(0,0,0,0.09)',
        }}
      >
        {label}
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
          gap: 14,
        }}
      >
        {courses.map((course, i) => {
          const color = CARD_COLORS[i % CARD_COLORS.length];
          const isTeacher = course.role === 'teacher';
          return (
            <div
              key={course.id}
              onClick={() => onOpen(course.id)}
              style={{
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.09)',
                borderRadius: 14,
                padding: '16px 18px',
                cursor: 'pointer',
                transition: 'box-shadow 0.12s, transform 0.12s',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
              onMouseEnter={(e) => {
                const el = e.currentTarget as HTMLElement;
                el.style.boxShadow = '0 4px 16px rgba(0,0,0,0.09)';
                el.style.transform = 'translateY(-1px)';
                onHover(course);
              }}
              onMouseLeave={(e) => {
                const el = e.currentTarget as HTMLElement;
                el.style.boxShadow = 'none';
                el.style.transform = 'none';
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 9,
                    background: color + '1a',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <BookOpen size={16} color={color} strokeWidth={1.75} />
                </div>
                <div style={{ fontSize: 15.5, fontWeight: 600, color: '#111', minWidth: 0 }}>
                  {course.title}
                </div>
              </div>

              <div style={{ fontSize: 12.5 }}>
                {isTeacher ? (
                  <span style={{ color: 'var(--acc)', fontWeight: 500 }}>{course.code}</span>
                ) : (
                  <>
                    <span style={{ color: 'var(--acc)', fontWeight: 500 }}>{course.subject}</span>
                    <span style={{ color: '#999' }}> · {course.teacherName}</span>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <span style={{ fontSize: 12.5, color: 'var(--acc)', fontWeight: 500 }}>
                    {isTeacher ? 'Manage course' : 'Open tutor'}
                  </span>
                  <ChevronRight size={14} color="var(--acc)" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function CourseLanding() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { courses, loading: coursesLoading } = useMyCourses();
  const [profileOpen, setProfileOpen] = useState(false);
  const [addCourseOpen, setAddCourseOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  // Redirect unauthenticated users; wait for loading state to resolve first
  useEffect(() => {
    if (user === null) router.replace('/login');
  }, [user, router]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // Don't render while loading or redirecting
  if (!user) return null;

  const initials = user.name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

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

        <div style={{ flex: 1 }} />

        {/* Profile with dropdown */}
        <div ref={profileRef} style={{ position: 'relative' }}>
          <button
            onClick={() => setProfileOpen((o) => !o)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 12px 6px 6px',
              borderRadius: 9,
              border: '1px solid rgba(0,0,0,0.13)',
              background: profileOpen ? 'rgba(0,0,0,0.03)' : 'transparent',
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
                letterSpacing: '0.02em',
              }}
            >
              {initials}
            </div>
            <span style={{ fontSize: 13.5, color: '#111', fontWeight: 500 }}>{user.name}</span>
          </button>

          {profileOpen && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                right: 0,
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.1)',
                borderRadius: 10,
                boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
                overflow: 'hidden',
                zIndex: 200,
                minWidth: 180,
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
                onClick={() => { logout(); router.replace('/login'); }}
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
      </header>

      {/* Main */}
      <main style={{ maxWidth: 820, margin: '0 auto', padding: '48px 32px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            marginBottom: 28,
          }}
        >
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 700, color: '#111', marginBottom: 4 }}>
              Your courses
            </h1>
            <p style={{ fontSize: 14, color: '#999' }}>Select a course to open your AI tutor</p>
          </div>
          <button
            onClick={() => setAddCourseOpen(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 16px',
              borderRadius: 10,
              border: 'none',
              background: 'var(--acc)',
              color: '#fff',
              fontSize: 13.5,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Plus size={15} strokeWidth={2.5} />
            Add a course
          </button>
        </div>

        {/* Course groups */}
        {coursesLoading ? null : courses.length === 0 ? (
          <p style={{ fontSize: 14, color: '#bbb' }}>
            No courses yet. Create one or join with a course code to get started.
          </p>
        ) : (
          <>
            <CourseGroup
              label="Classes you teach"
              courses={courses.filter((c) => c.role === 'teacher')}
              onOpen={(id) => router.push(`/teacher/${id}`)}
              onHover={(course) => {
                router.prefetch(`/teacher/${course.id}`);
                prefetchCourse(course.id);
              }}
            />
            <CourseGroup
              label="Classes you're enrolled in"
              courses={courses.filter((c) => c.role === 'student')}
              onOpen={(id) => router.push(`/course/${id}`)}
              onHover={(course) => {
                router.prefetch(`/course/${course.id}`);
                prefetchCourse(course.id);
              }}
            />
          </>
        )}
      </main>

      {addCourseOpen && <AddCourseModal onClose={() => setAddCourseOpen(false)} />}
    </div>
  );
}
