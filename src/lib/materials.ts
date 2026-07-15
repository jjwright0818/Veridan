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

export function useMaterials(courseId: string) {
  const [sections, setSections] = useState<TeacherSection[]>([]);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    const { data } = await api<{ sections: TeacherSection[] }>(`/api/classes/${courseId}/materials`);
    setSections(data?.sections ?? []);
    setLoading(false);
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
