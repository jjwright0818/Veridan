'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

export type Role = 'teacher' | 'student';

export interface Course {
  id: string;
  title: string;
  subject: string;
  code: string; // populated for the owner only, '' otherwise
  role: Role;
  teacherName: string;
  startDate: string | null; // "YYYY-MM-DD" — teacher-set term start, or null
}

export function useMyCourses() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    const { data } = await api<{ classes: Course[] }>('/api/classes');
    setCourses(data?.classes ?? []);
    setLoading(false);
  }

  useEffect(() => {
    refresh();
  }, []);

  return { courses, loading, refresh };
}

// undefined = loading, null = not found or not a member
export function useCourse(id: string) {
  const [course, setCourse] = useState<Course | null | undefined>(undefined);

  async function refresh() {
    const { data } = await api<Course>(`/api/classes/${id}`);
    setCourse(data);
  }

  useEffect(() => {
    let cancelled = false;
    setCourse(undefined);
    api<Course>(`/api/classes/${id}`).then(({ data }) => {
      if (!cancelled) setCourse(data);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return { course, refresh };
}

export function createCourse(name: string, subject: string) {
  return api<Course>('/api/classes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, subject }),
  });
}

export function joinCourse(code: string) {
  return api<Course>('/api/classes/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
}

export function updateCourse(id: string, patch: { name: string; subject: string; startDate: string | null }) {
  return api<Course>(`/api/classes/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export interface RosterEntry {
  code: string; // '' for the teacher entry — nothing to remove/unenroll
  name: string;
  email: string;
  joinedAt: string;
  role: Role;
}

export function useRoster(id: string) {
  const [roster, setRoster] = useState<RosterEntry[]>([]);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    const { data } = await api<{ roster: RosterEntry[] }>(`/api/classes/${id}/roster`);
    setRoster(data?.roster ?? []);
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api<{ roster: RosterEntry[] }>(`/api/classes/${id}/roster`).then(({ data }) => {
      if (!cancelled) {
        setRoster(data?.roster ?? []);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return { roster, loading, refresh };
}

export function removeStudent(classId: string, code: string) {
  return api<{ ok: true }>(`/api/classes/${classId}/roster/${code}`, { method: 'DELETE' });
}
