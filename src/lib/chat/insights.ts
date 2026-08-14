import { createAdminClient } from '@/lib/db/admin';
import type { StudentStruggle } from '@/lib/chat/memorySchema';

// Teacher-facing "recurring struggles" surfacing (outline.md Phase 4 item
// #24 — explicitly scoped there as a thin slice, not a full analytics
// dashboard). Reconnected to student_memory (this session's nightly
// batch consolidation feature, src/lib/chat/memory.ts) — the old source,
// chat_messages.struggling/.topic, was pure per-turn telemetry with no
// real-time behavioral effect and has been removed from the live model's
// output entirely (always false/null now), so scanning it here would
// silently return nothing. student_memory.struggles is the merged,
// nightly-consolidated replacement signal — see
// supabase/migrations/0016_student_memory.sql's header comment for its
// shape. Return shape here is UNCHANGED on purpose: /api/classes/[id]/struggles
// needs zero changes, and its .materials half is still consumed by the
// engagement dashboard (src/components/teacher/MaterialStruggles.tsx) —
// the standalone "Insights" tab that used to own this call was removed
// (subsumed by that dashboard) but this endpoint/aggregation lives on.
// The .topics half is unused now (was the tab's "broader concept
// patterns" list, redundant with the dashboard's topic-reach bar chart)
// but kept computed since it's cheap and the API shape shouldn't churn.
//
// Aggregated in application code rather than a SQL view/RPC — same call
// made for chunking/dedup elsewhere in this repo, at this data volume (a
// single class).

export interface MaterialStruggle {
  materialId: string;
  materialName: string;
  problemLabel: string | null;
  studentCount: number;
  lastSeen: string;
}

export interface TopicStruggle {
  topic: string;
  studentCount: number;
  lastSeen: string;
}

const MIN_TOPIC_STUDENTS = 2; // one student's one bad day isn't "a lot of mistakes"

export async function getStruggleInsights(
  classId: string,
  days = 7
): Promise<{ materials: MaterialStruggle[]; topics: TopicStruggle[] }> {
  const db = createAdminClient();
  // student_memory.struggles carries a lastObserved date (YYYY-MM-DD, no
  // time component — see memorySchema.ts), so the recency cutoff is
  // computed and compared as a plain date string, not a timestamp.
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // owner_role='student' exclusion (a teacher's own preview conversations
  // must never count as a student struggling) already happened upstream,
  // at consolidation time — memory.ts's selectDailyMessages only ever
  // reads chat_sessions.owner_role='student' rows, so a teacher preview
  // session never contributes a struggle to student_memory in the first
  // place. No further filtering needed here.
  const { data: rows, error } = await db.from('student_memory').select('owner_code, struggles').eq('class_id', classId);
  if (error) throw new Error(error.message);
  if (!rows || rows.length === 0) return { materials: [], topics: [] };

  interface MaterialGroup {
    problemLabel: string | null;
    students: Set<string>;
    lastSeen: string;
  }
  const materialGroups = new Map<string, MaterialGroup>();
  interface TopicGroup {
    students: Set<string>;
    lastSeen: string;
  }
  const topicGroups = new Map<string, TopicGroup>();
  const materialIds = new Set<string>();

  for (const row of rows) {
    const ownerCode = row.owner_code as string;
    const struggles = (row.struggles as StudentStruggle[] | null) ?? [];

    for (const s of struggles) {
      if (!s.lastObserved || s.lastObserved < cutoff) continue;

      if (s.materialId) {
        materialIds.add(s.materialId);
        const key = `${s.materialId}::${s.problemLabel ?? ''}`;
        const existing = materialGroups.get(key);
        if (existing) {
          existing.students.add(ownerCode);
          if (s.lastObserved > existing.lastSeen) existing.lastSeen = s.lastObserved;
        } else {
          materialGroups.set(key, { problemLabel: s.problemLabel, students: new Set([ownerCode]), lastSeen: s.lastObserved });
        }
      }

      if (s.topic) {
        const existing = topicGroups.get(s.topic);
        if (existing) {
          existing.students.add(ownerCode);
          if (s.lastObserved > existing.lastSeen) existing.lastSeen = s.lastObserved;
        } else {
          topicGroups.set(s.topic, { students: new Set([ownerCode]), lastSeen: s.lastObserved });
        }
      }
    }
  }

  let materialNames = new Map<string, string>();
  if (materialIds.size > 0) {
    const { data: materials, error: materialsError } = await db.from('materials').select('id, name').in('id', [...materialIds]);
    if (materialsError) throw new Error(materialsError.message);
    materialNames = new Map((materials ?? []).map((m) => [m.id as string, m.name as string]));
  }

  const materials = [...materialGroups.entries()]
    .map(([key, g]) => {
      const materialId = key.split('::')[0];
      return {
        materialId,
        materialName: materialNames.get(materialId) ?? 'Untitled material',
        problemLabel: g.problemLabel,
        studentCount: g.students.size,
        lastSeen: g.lastSeen,
      };
    })
    .sort((a, b) => b.studentCount - a.studentCount);

  const topics = [...topicGroups.entries()]
    .map(([topic, g]) => ({ topic, studentCount: g.students.size, lastSeen: g.lastSeen }))
    .filter((t) => t.studentCount >= MIN_TOPIC_STUDENTS)
    .sort((a, b) => b.studentCount - a.studentCount);

  return { materials, topics };
}
