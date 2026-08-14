import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { resolveDistressFlag } from '@/lib/chat/distress';

// Teacher-only "mark as handled" action for the dashboard safety banner
// — the one write path that clears a confirmed flag out of
// getUnresolvedDistressFlags (src/lib/chat/distress.ts), so the banner
// disappears once a teacher has actually acted on it rather than
// lingering indefinitely. Scoped to (flagId, classId) inside
// resolveDistressFlag itself, same defense-in-depth posture as
// history.ts's getOwnedSession — a teacher can't resolve another class's
// flag by guessing a uuid even if they somehow got hold of one.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string; flagId: string }> }) {
  const { id: classId, flagId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth || auth.role !== 'teacher') return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const resolved = await resolveDistressFlag(flagId, classId, auth.userId);
  if (!resolved) return NextResponse.json({ error: 'Flag not found.' }, { status: 404 });

  return NextResponse.json({ ok: true });
}
