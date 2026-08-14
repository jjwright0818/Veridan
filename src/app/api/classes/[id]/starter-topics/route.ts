import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { getStarterTopics } from '@/lib/chat/starterTopics';

// Real data behind WelcomeCards.tsx's starter-topic cards — replaces
// the old hardcoded 3-card mock entirely. Same auth pattern as the
// other student's-own-data routes under classes/[id] (chat-sessions,
// materials/student): requireClassAccess resolves this caller's own
// ownerCode (their pseudonym if a student, their raw id if a teacher
// previewing), so this can never return another student's struggles or
// history — there's no path here that takes a code from the request.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const cards = await getStarterTopics(classId, auth.ownerCode);
  return NextResponse.json({ cards });
}
