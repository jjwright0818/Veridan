import { createAdminClient } from '@/lib/db/admin';

// Teacher-facing "recurring struggles" surfacing (outline.md Phase 4 item
// #24 — explicitly scoped there as a thin slice, not a full analytics
// dashboard). Two granularities from the same tagged chat_messages rows:
// material-level ("4 students were working through Homework 4 and
// struggled on Question 3") and topic-level ("the quotient rule had a
// lot of mistakes"). Aggregated in application code rather than a SQL
// view/RPC — matches this repo's existing preference for simple
// client-side logic over new SQL machinery at this data volume (a single
// class, one week), the same call made for chunking and dedup elsewhere.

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
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  // owner_role = 'student' only — a teacher's own preview conversations
  // (Step 3.10, persisted the same way a student's are) must never count
  // as a student struggling in the teacher's own insight view.
  const { data: sessions, error: sessionsError } = await db
    .from('chat_sessions')
    .select('id, owner_code')
    .eq('class_id', classId)
    .eq('owner_role', 'student');
  if (sessionsError) throw new Error(sessionsError.message);
  const studentCodeBySession = new Map((sessions ?? []).map((s) => [s.id as string, s.owner_code as string]));
  const sessionIds = [...studentCodeBySession.keys()];
  if (sessionIds.length === 0) return { materials: [], topics: [] };

  const { data: rows, error } = await db
    .from('chat_messages')
    .select('session_id, topic, material_id, problem_label, created_at')
    .eq('struggling', true)
    .in('session_id', sessionIds)
    .gte('created_at', since);
  if (error) throw new Error(error.message);

  const materialIds = [...new Set((rows ?? []).map((r) => r.material_id).filter((id): id is string => !!id))];
  let materialNames = new Map<string, string>();
  if (materialIds.length > 0) {
    const { data: materials, error: materialsError } = await db.from('materials').select('id, name').in('id', materialIds);
    if (materialsError) throw new Error(materialsError.message);
    materialNames = new Map((materials ?? []).map((m) => [m.id as string, m.name as string]));
  }

  interface MaterialGroup {
    materialName: string;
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

  for (const row of rows ?? []) {
    const studentCode = studentCodeBySession.get(row.session_id as string);
    if (!studentCode) continue;
    const createdAt = row.created_at as string;

    if (row.material_id) {
      const key = `${row.material_id}::${row.problem_label ?? ''}`;
      const existing = materialGroups.get(key);
      if (existing) {
        existing.students.add(studentCode);
        if (createdAt > existing.lastSeen) existing.lastSeen = createdAt;
      } else {
        materialGroups.set(key, {
          materialName: materialNames.get(row.material_id as string) ?? 'Untitled material',
          problemLabel: row.problem_label as string | null,
          students: new Set([studentCode]),
          lastSeen: createdAt,
        });
      }
    }

    if (row.topic) {
      const existing = topicGroups.get(row.topic as string);
      if (existing) {
        existing.students.add(studentCode);
        if (createdAt > existing.lastSeen) existing.lastSeen = createdAt;
      } else {
        topicGroups.set(row.topic as string, { students: new Set([studentCode]), lastSeen: createdAt });
      }
    }
  }

  const materials = [...materialGroups.entries()]
    .map(([key, g]) => ({
      materialId: key.split('::')[0],
      materialName: g.materialName,
      problemLabel: g.problemLabel,
      studentCount: g.students.size,
      lastSeen: g.lastSeen,
    }))
    .sort((a, b) => b.studentCount - a.studentCount);

  const topics = [...topicGroups.entries()]
    .map(([topic, g]) => ({ topic, studentCount: g.students.size, lastSeen: g.lastSeen }))
    .filter((t) => t.studentCount >= MIN_TOPIC_STUDENTS)
    .sort((a, b) => b.studentCount - a.studentCount);

  return { materials, topics };
}
