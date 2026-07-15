import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { listSessionsForOwner } from '@/lib/chat/history';

// Real "recent chats" data for the sidebar (outline.md #20/#22) — same
// for both roles now (Step 3.10): a teacher gets their own preview
// history back here just like a student gets theirs, scoped by
// auth.ownerCode either way.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const sessions = await listSessionsForOwner(classId, auth.ownerCode);
  return NextResponse.json({ sessions });
}
