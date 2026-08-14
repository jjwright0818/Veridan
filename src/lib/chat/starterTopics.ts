import { createAdminClient } from '@/lib/db/admin';
import { pickPrimaryStruggle } from '@/lib/chat/memory';
import { listSessionsForOwner } from '@/lib/chat/history';
import type { StudentStruggle } from '@/lib/chat/memorySchema';

// Real replacement for WelcomeCards.tsx's old hardcoded 3-card mock.
// Three independent slots, each either real or absent — never padded
// with fake content just to keep the UI at exactly 3 cards. Priority
// per the founder's own framing: (1) this student's biggest struggle,
// (2) their most recent chat continuation, (3) the most recently-taught
// class, falling back to a generic "explore the material" prompt if
// nothing has a recent date but there's still real material to point at.

export interface StarterTopicCard {
  kind: 'struggle' | 'continuation' | 'recent' | 'explore';
  title: string;
  subtitle: string;
  prompt: string;
}

// Same order-of-magnitude "recent enough to call it out by name" window
// as memory.ts's STRUGGLE_STALE_AFTER_DAYS (14 days) — long enough that
// a section taught right before a weekend/short break still reads as
// "the latest class," short enough that pointing at something taught a
// month ago wouldn't be mistaken for today's material.
const RECENT_SECTION_DAYS = 14;

function isRecent(dateStr: string | null): boolean {
  if (!dateStr) return false;
  const ms = Date.now() - new Date(`${dateStr}T00:00:00Z`).getTime();
  return ms >= 0 && ms <= RECENT_SECTION_DAYS * 24 * 60 * 60 * 1000;
}

function severityLabel(severity: StudentStruggle['severity']): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

async function buildStruggleCard(classId: string, ownerCode: string): Promise<StarterTopicCard | null> {
  const db = createAdminClient();
  // Single-student, single-class row — never another student's, by
  // construction of the (class_id, owner_code) unique key this queries.
  const { data, error } = await db
    .from('student_memory')
    .select('struggles')
    .eq('class_id', classId)
    .eq('owner_code', ownerCode)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const struggles = (data?.struggles as StudentStruggle[] | null) ?? [];
  const primary = pickPrimaryStruggle(struggles);
  if (!primary) return null;

  let materialName: string | null = null;
  if (primary.materialId) {
    const { data: material } = await db.from('materials').select('name').eq('id', primary.materialId).maybeSingle();
    materialName = (material?.name as string | undefined) ?? null;
  }

  const context = [primary.problemLabel, materialName].filter(Boolean).join(' — ');
  return {
    kind: 'struggle',
    title: `Work on ${primary.topic}`,
    subtitle: `${severityLabel(primary.severity)} struggle · last seen ${primary.lastObserved}`,
    prompt: `Can we work on ${primary.topic}${context ? ` (${context})` : ''}?`,
  };
}

async function buildContinuationCard(classId: string, ownerCode: string): Promise<StarterTopicCard | null> {
  const sessions = await listSessionsForOwner(classId, ownerCode);
  const latest = sessions[0];
  if (!latest) return null;

  return {
    kind: 'continuation',
    title: 'Pick up where you left off',
    subtitle: latest.title ?? 'Continue your last conversation',
    prompt: latest.title
      ? `Can we pick up where I left off with ${latest.title}?`
      : 'Can we pick up where I left off with my last conversation?',
  };
}

async function hasVisibleMaterial(classId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data: sections, error: sectionsError } = await db.from('sections').select('id').eq('class_id', classId);
  if (sectionsError) throw new Error(sectionsError.message);
  const sectionIds = (sections ?? []).map((s) => s.id as string);
  if (sectionIds.length === 0) return false;

  const { count, error } = await db
    .from('materials')
    .select('id', { count: 'exact', head: true })
    .in('section_id', sectionIds)
    .neq('access', 'Hidden');
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

async function buildRecentOrFallbackCard(classId: string): Promise<StarterTopicCard | null> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('sections')
    .select('title, taught_date')
    .eq('class_id', classId)
    .not('taught_date', 'is', null)
    .order('taught_date', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);

  const latest = data?.[0];
  if (latest && isRecent(latest.taught_date as string)) {
    return {
      kind: 'recent',
      title: "Go over the latest class",
      subtitle: `${latest.title} · taught ${latest.taught_date}`,
      prompt: `Can you walk me through ${latest.title}?`,
    };
  }

  // Nothing dated recently enough to call out by name — fall back to a
  // generic but still-real prompt, only if there's actually material to
  // explore. A brand new class with nothing posted yet skips this slot
  // entirely rather than showing a fallback that points at nothing.
  if (await hasVisibleMaterial(classId)) {
    return {
      kind: 'explore',
      title: 'Explore the course material',
      subtitle: "Ask about anything covered so far",
      prompt: "What has this class covered so far? Give me an overview.",
    };
  }

  return null;
}

// Returns 0-3 real cards, in priority order. Callers must not pad the
// result — an empty array is a real, meaningful state (brand new
// student, nothing taught yet) that the UI shows its own welcoming
// empty state for, not an error.
export async function getStarterTopics(classId: string, ownerCode: string): Promise<StarterTopicCard[]> {
  const [struggle, continuation, recent] = await Promise.all([
    buildStruggleCard(classId, ownerCode),
    buildContinuationCard(classId, ownerCode),
    buildRecentOrFallbackCard(classId),
  ]);
  return [struggle, continuation, recent].filter((c): c is StarterTopicCard => c !== null);
}
