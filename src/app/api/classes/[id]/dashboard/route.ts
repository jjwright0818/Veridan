import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { getClassEngagementSnapshot } from '@/lib/chat/memory';

// Teacher-only analytics dashboard data (donut/bar/roster) — same
// auth posture as GET /api/classes/[id]/struggles: requireClassAccess
// resolves 'teacher' only for the class's actual owner, nothing else
// can read another class's per-student engagement data.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth || auth.role !== 'teacher') return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const snapshot = await getClassEngagementSnapshot(classId);
  return NextResponse.json(snapshot);
}
