'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCourse } from '@/lib/courses';
import ChatPage from '@/components/student/ChatPage';

// The teacher's "try it as a student" chat — a real dedicated page
// (Step 3.13), not an embedded dashboard tab. Same underlying
// experience as the student's own chat (ChatPage is the literal same
// component both routes render), just with a back link to the teacher
// dashboard instead of "All courses." This is what keeps the two roles
// in sync going forward — there is only one chat implementation to
// drift out of sync with.
export default function TeacherChatPage() {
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

  return <ChatPage courseId={courseId} course={course} backHref={`/teacher/${courseId}`} backLabel="Dashboard" />;
}
