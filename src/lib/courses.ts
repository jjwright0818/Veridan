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

// Shared in-memory cache for per-course data, keyed by course id. Every
// route under /teacher/[id]/* and /course/[id] calls useCourse for the
// SAME id as the user navigates between them (main page, dashboard,
// chat, item edit) — without this, each of those is a brand-new page
// component mount that redid the exact "/api/classes/:id" fetch that a
// sibling route had already just made seconds earlier, which is most of
// the visible loading gap between nav clicks. Deliberately never caches
// a null/failed result (see loadCourse) so a transient error or an
// access change still gets re-checked on the next mount instead of
// sticking for the rest of the session — only successful lookups are
// cached. Like classMaterialsCache.ts, this is a plain module-level Map
// that resets on hard reload; that's fine, it only needs to survive the
// tab's lifetime.
const courseCache = new Map<string, Course>();
const courseInFlight = new Map<string, Promise<Course | null>>();

function loadCourse(id: string): Promise<Course | null> {
  const cached = courseCache.get(id);
  if (cached !== undefined) return Promise.resolve(cached);

  const existing = courseInFlight.get(id);
  if (existing) return existing;

  const fetchPromise = api<Course>(`/api/classes/${id}`).then(({ data }) => {
    courseInFlight.delete(id);
    if (data) courseCache.set(id, data);
    return data;
  });
  courseInFlight.set(id, fetchPromise);
  return fetchPromise;
}

// Fire-and-forget entry point for prefetching — nav surfaces (course
// picker cards, teacher tab bar) call this on hover/mount, well before
// the destination page ever mounts its own useCourse(id), so by the
// time it does, this is very likely already warm.
export function prefetchCourse(id: string): void {
  void loadCourse(id);
}

// undefined = loading, null = not found or not a member
export function useCourse(id: string) {
  const [course, setCourse] = useState<Course | null | undefined>(() => courseCache.get(id));

  async function refresh() {
    const { data } = await api<Course>(`/api/classes/${id}`);
    if (data) courseCache.set(id, data);
    setCourse(data);
  }

  useEffect(() => {
    let cancelled = false;
    // Only show the loading state if we don't already have a cached
    // answer for this id — otherwise render it immediately and let the
    // fetch (deduped/skipped by loadCourse if already cached) resolve
    // quietly underneath.
    if (!courseCache.has(id)) setCourse(undefined);
    loadCourse(id).then((data) => {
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
