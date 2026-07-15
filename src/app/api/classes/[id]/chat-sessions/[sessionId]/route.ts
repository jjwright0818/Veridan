import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { getOwnedSession, getSessionMessagesForDisplay } from '@/lib/chat/history';
import { getUserIdentity } from '@/lib/identity/admin';
import { unscrubNames } from '@/lib/scrub/names';

// Reopening a past conversation from the sidebar — either role (Step
// 3.10). Ownership is checked by (classId, ownerCode), not just the
// session id — see getOwnedSession; this is what stops a student
// reading another student's (or a teacher's) conversation just by
// observing a uuid. Stored content is always scrubbed (placeholder
// tokens, never a real name — see the chat_messages migration), so it's
// unscrubbed here, once, right before the caller actually sees it.
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; sessionId: string }> }
) {
  const { id: classId, sessionId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const owned = await getOwnedSession(sessionId, classId, auth.ownerCode);
  if (!owned) return NextResponse.json({ error: 'Not found.' }, { status: 404 });

  const { firstName, lastName, nickname } = await getUserIdentity(auth.userId);
  const names = { firstName, lastName, nickname };

  const messages = await getSessionMessagesForDisplay(sessionId);
  return NextResponse.json({
    messages: messages.map((m) => ({ id: m.id, role: m.role, content: unscrubNames(m.content, names) })),
  });
}
