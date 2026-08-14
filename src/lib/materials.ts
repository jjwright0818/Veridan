'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

export type Access = 'Students' | 'Bot only' | 'Hidden';

export type ContextAfter = { status: 'found'; text: string } | { status: 'file-end' } | { status: 'unknown' };

export interface FlaggedLine {
  index: number;
  text: string;
  confidence: number;
  page?: number;
  suggestedText?: string;
  contextAfter: ContextAfter;
}

export interface TeacherItem {
  id: string;
  name: string;
  type: string;
  dueDate: string | null;
  opensDate: string | null;
  closesDate: string | null;
  access: Access;
  status: string;
  flaggedLineCount: number;
  flaggedLines: FlaggedLine[];
  reviewedAt: string | null;
}

export interface TeacherSection {
  id: string;
  title: string;
  taughtDate: string | null;
  prerequisites: string[];
  items: TeacherItem[];
}

// Same shared-cache pattern as prefetchCourse/useCourse in
// src/lib/courses.ts, applied to the materials list: the teacher page
// (Assignments tab) and the item edit page both call useMaterials for
// the same courseId, and the teacher page always fetches it up front
// (materials load regardless of which tab is active) — so by the time
// a teacher clicks into an item from the Assignments tab, this is
// already warm and the edit page skips its own fetch entirely. Only
// successful fetches are cached (mirroring courses.ts) so a transient
// error doesn't stick around — the next mount just retries.
const materialsCache = new Map<string, TeacherSection[]>();
const materialsInFlight = new Map<string, Promise<TeacherSection[]>>();

function loadMaterials(courseId: string): Promise<TeacherSection[]> {
  const cached = materialsCache.get(courseId);
  if (cached !== undefined) return Promise.resolve(cached);

  const existing = materialsInFlight.get(courseId);
  if (existing) return existing;

  const fetchPromise = api<{ sections: TeacherSection[] }>(`/api/classes/${courseId}/materials`).then(({ data }) => {
    materialsInFlight.delete(courseId);
    if (data) {
      materialsCache.set(courseId, data.sections);
      return data.sections;
    }
    return [];
  });
  materialsInFlight.set(courseId, fetchPromise);
  return fetchPromise;
}

// Fire-and-forget prefetch entry point, mirroring prefetchCourse.
export function prefetchMaterials(courseId: string): void {
  void loadMaterials(courseId);
}

export function useMaterials(courseId: string) {
  const [sections, setSections] = useState<TeacherSection[]>(() => materialsCache.get(courseId) ?? []);
  const [loading, setLoading] = useState(() => !materialsCache.has(courseId));

  async function refresh() {
    setLoading(true);
    const { data } = await api<{ sections: TeacherSection[] }>(`/api/classes/${courseId}/materials`);
    const nextSections = data?.sections ?? [];
    if (data) materialsCache.set(courseId, nextSections);
    setSections(nextSections);
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    if (!materialsCache.has(courseId)) setLoading(true);
    loadMaterials(courseId).then((nextSections) => {
      if (!cancelled) {
        setSections(nextSections);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  return { sections, loading, refresh };
}

export function uploadMaterial(classId: string, sectionId: string | null, file: File) {
  const formData = new FormData();
  formData.append('classId', classId);
  if (sectionId) formData.append('sectionId', sectionId);
  formData.append('file', file);
  return api<TeacherItem & { deduped: boolean }>('/api/materials', { method: 'POST', body: formData });
}

export function updateMaterial(
  id: string,
  patch: {
    name: string;
    type: string;
    access: Access;
    dueDate: string | null;
    opensDate: string | null;
    closesDate: string | null;
  }
) {
  return api<TeacherItem>(`/api/materials/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function approveMaterial(id: string) {
  return api<TeacherItem>(`/api/materials/${id}/approve`, { method: 'POST' });
}

// Clears one specific flagged line once a teacher has checked it —
// either approved as-is, or replaced with their own plain-English
// description (rewrite), which gets appended to the material's content
// rather than spliced in at the original position (see the route for
// why). index refers to the line's position in the current flaggedLines
// array from the server, not a fixed id.
export function clearMaterialFlag(id: string, index: number, rewrite?: string) {
  return api<TeacherItem>(`/api/materials/${id}/clear-flag`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ index, rewrite }),
  });
}

export function deleteMaterial(id: string) {
  return api<{ ok: true }>(`/api/materials/${id}`, { method: 'DELETE' });
}

export function approveAllMaterials(classId: string) {
  return api<{ approved: number }>(`/api/classes/${classId}/materials/approve-all`, { method: 'POST' });
}

export function createSection(classId: string, title: string) {
  return api<TeacherSection>(`/api/classes/${classId}/materials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
}

export function updateSection(
  id: string,
  patch: { title?: string; taughtDate?: string | null; prerequisites?: string[] }
) {
  return api<TeacherSection>(`/api/sections/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteSection(id: string) {
  return api<{ ok: true }>(`/api/sections/${id}`, { method: 'DELETE' });
}
