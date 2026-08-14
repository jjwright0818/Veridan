import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { getUnresolvedDistressFlags } from '@/lib/chat/distress';

// Teacher-only — backs the dashboard's safety banner
// (src/components/teacher/DistressBanner.tsx). Same auth posture as
// GET /api/classes/[id]/dashboard: requireClassAccess resolves 'teacher'
// only for the class's actual owner. Genuinely conditional — returns an
// empty array whenever there's nothing unresolved, never a static
// fixture (see getUnresolvedDistressFlags, which only ever selects
// confirmed + unresolved rows).
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth || auth.role !== 'teacher') return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const flags = await getUnresolvedDistressFlags(classId);
  return NextResponse.json({ flags });
}
