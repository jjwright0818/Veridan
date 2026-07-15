import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { getStruggleInsights } from '@/lib/chat/insights';

// Teacher-only — "recurring struggles this week" (outline.md Phase 4
// item #24). Owner-checked the same way the roster is: requireClassAccess
// already resolves 'teacher' only for the class's actual owner.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth || auth.role !== 'teacher') return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const insights = await getStruggleInsights(classId);
  return NextResponse.json(insights);
}
