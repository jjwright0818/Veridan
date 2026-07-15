'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCourse } from '@/lib/courses';
import ChatPage from '@/components/student/ChatPage';

export default function CoursePage() {
  const params = useParams();
  const router = useRouter();
  const courseId = params.id as string;
  const { course } = useCourse(courseId);

  if (course === null) {
    router.replace('/');
    return null;
  }
  if (course === undefined) return null;

  return <ChatPage courseId={courseId} course={course} />;
}
