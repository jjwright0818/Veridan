'use client';

// Tiny shared fetch wrapper used by src/lib/courses.ts and
// src/lib/materials.ts — not worth a heavier client library for the
// handful of JSON API routes this app has.
export async function api<T>(
  path: string,
  init?: RequestInit
): Promise<{ data: T | null; error: string | null }> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { data: null, error: body.error || 'Something went wrong.' };
  return { data: body as T, error: null };
}
