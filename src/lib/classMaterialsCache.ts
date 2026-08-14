'use client';

import { api } from '@/lib/api';

// Shared in-memory cache for the student-facing "attach course material"
// list (Composer.tsx's MaterialPanel). That panel used to fetch
// /api/classes/:id/materials/student fresh on every open — cheap on the
// server, but it meant a "Loading…" flash every single time a student
// clicked the + button, even within the same chat session where the
// underlying material list essentially never changes. This module lets
// Composer prefetch the list as soon as a course is known, cache it by
// courseId, and have MaterialPanel render instantly from that cache
// instead — including across Composer remounts (it remounts on every
// chat switch via key={activeChat} in ChatPage.tsx).
//
// Deliberately NOT persisted to sessionStorage/localStorage — it only
// needs to survive for the lifetime of the tab, and keeping it in a
// plain module-level Map is enough for that. It resets on a hard reload,
// which is fine: the whole point is avoiding refetches within a browsing
// session, not caching across visits.

export interface StudentMaterial {
  id: string;
  name: string;
  type: string;
}

export interface StudentSection {
  id: string;
  title: string;
  taughtDate: string | null;
  materials: StudentMaterial[];
}

type Listener = (sections: StudentSection[]) => void;

const cache = new Map<string, StudentSection[]>();
// Dedupes concurrent fetches for the same course — e.g. Composer's
// prefetch-on-mount effect and a student clicking the panel open before
// that prefetch has landed both call in, and should share one request.
const inFlight = new Map<string, Promise<StudentSection[]>>();
// When each course's cache entry was last populated, for the staleness
// check below.
const fetchedAt = new Map<string, number>();
const listeners = new Map<string, Set<Listener>>();

// How long a cached entry is served as-is before a background refresh is
// kicked off. This is a pragmatic middle ground: within this window,
// every open/close/switch-chat is instant with zero network traffic; once
// it elapses, the NEXT request for that course still returns the cached
// value immediately (never blocking on a spinner) but also quietly
// refetches in the background and notifies subscribers if the data
// changed, so newly-approved/uploaded material still shows up within a
// session without the student ever hard-refreshing the page.
const STALE_MS = 60_000;

async function fetchSections(courseId: string): Promise<StudentSection[]> {
  try {
    const { data } = await api<{ sections: StudentSection[] }>(`/api/classes/${courseId}/materials/student`);
    return data?.sections ?? [];
  } catch {
    // Matches the original inline fetch's failure behavior (an empty
    // list rather than a thrown error) — this is called fire-and-forget
    // from Composer's prefetch effect, so it must never produce an
    // unhandled rejection.
    return [];
  }
}

function notify(courseId: string, sections: StudentSection[]) {
  listeners.get(courseId)?.forEach((listener) => listener(sections));
}

// Returns whatever's cached right now, synchronously, with no network
// involved — undefined means "never fetched for this course yet," which
// is the only case MaterialPanel should show a loading state for.
export function getCachedMaterials(courseId: string): StudentSection[] | undefined {
  return cache.get(courseId);
}

// Ensures there's a fresh-enough entry for courseId, fetching (or
// reusing an in-flight fetch) as needed, and returns a promise that
// resolves once the cache reflects at least SOME data for this course
// (immediately, if an unexpired cache entry already exists).
export function loadMaterials(courseId: string): Promise<StudentSection[]> {
  const existing = inFlight.get(courseId);
  if (existing) return existing;

  const cached = cache.get(courseId);
  if (cached !== undefined) {
    const age = Date.now() - (fetchedAt.get(courseId) ?? 0);
    if (age < STALE_MS) return Promise.resolve(cached);

    // Stale, not absent — serve the cached value immediately, but
    // refresh silently in the background and notify subscribers only if
    // that refresh actually lands new data.
    const refresh = fetchSections(courseId).then((sections) => {
      cache.set(courseId, sections);
      fetchedAt.set(courseId, Date.now());
      inFlight.delete(courseId);
      notify(courseId, sections);
      return sections;
    });
    inFlight.set(courseId, refresh);
    return Promise.resolve(cached);
  }

  // Genuine first-ever fetch for this course.
  const fetchPromise = fetchSections(courseId).then((sections) => {
    cache.set(courseId, sections);
    fetchedAt.set(courseId, Date.now());
    inFlight.delete(courseId);
    notify(courseId, sections);
    return sections;
  });
  inFlight.set(courseId, fetchPromise);
  return fetchPromise;
}

// Fire-and-forget entry point for prefetching — Composer calls this as
// soon as course.id is known (mount), well before the panel is ever
// opened, so the cache is very likely already warm by the time a student
// clicks through to it.
export function prefetchMaterials(courseId: string): void {
  void loadMaterials(courseId);
}

// Lets MaterialPanel react to a background refresh (see loadMaterials'
// stale-cache branch above) landing new data while it's mounted, without
// re-showing a loading state.
export function subscribeMaterials(courseId: string, listener: Listener): () => void {
  let set = listeners.get(courseId);
  if (!set) {
    set = new Set();
    listeners.set(courseId, set);
  }
  set.add(listener);
  return () => {
    set!.delete(listener);
    if (set!.size === 0) listeners.delete(courseId);
  };
}
