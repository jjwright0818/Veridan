'use client';

import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useCourse } from '@/lib/courses';
import EngagementDashboard from '@/components/teacher/EngagementDashboard';

// Teacher analytics dashboard — a dedicated route (same pattern as
// teacher/[id]/chat/page.tsx) rather than a tab embedded in the main
// teacher page, since it needs its own scrollable, roomier layout for
// the donut/bar/roster rather than sharing the tab bar's cramped
// content area.
export default function TeacherDashboardPage() {
  const params = useParams();
  const router = useRouter();
  const courseId = params.id as string;
  const { course } = useCourse(courseId);

  if (course === null) {
    router.replace('/');
    return null;
  }
  if (course === undefined) return null;
  if (course.role !== 'teacher') {
    router.replace(`/course/${courseId}`);
    return null;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--app-bg)', overflow: 'hidden' }}>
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
          href={`/teacher/${courseId}`}
          style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13.5, color: '#aaa', textDecoration: 'none', flexShrink: 0 }}
        >
          <ArrowLeft size={14} strokeWidth={2} />
          Dashboard
        </Link>
        <span style={{ color: '#ddd' }}>·</span>
        <span style={{ fontSize: 15.5, fontWeight: 700, color: '#111', flex: 1 }}>
          {course.title}
          <span style={{ color: '#bbb', fontWeight: 400, marginLeft: 6 }}>· Engagement</span>
        </span>
      </div>

      <div style={{ flex: 1, overflow: 'auto' }}>
        <EngagementDashboard classId={courseId} />
      </div>
    </div>
  );
}
