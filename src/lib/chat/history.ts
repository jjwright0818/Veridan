import { createAdminClient } from '@/lib/db/admin';
import type { ChatTurn } from '@/lib/llm/chat';

// Real conversation persistence (outline.md Phase 3 item #20), keyed to
// an owner code — a student's pseudonym, or (as of Step 3.10) a
// teacher's raw identity-project user id for their own preview chats.
// See supabase/migrations/0005_chat_history.sql / 0006_chat_owner_rename.sql
// and CLAUDE.md invariant 1 for why a student is never referenced by
// anything but their pseudonym here.

export interface ChatSessionSummary {
  id: string;
  title: string | null;
  updatedAt: string;
}

export async function createSession(
  classId: string,
  ownerCode: string,
  ownerRole: 'student' | 'teacher',
  mainSectionId?: string
): Promise<string> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('chat_sessions')
    .insert({ class_id: classId, owner_code: ownerCode, owner_role: ownerRole, attached_section_id: mainSectionId ?? null })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

// Scoped to (classId, ownerCode) as well as the id itself — a session id
// alone isn't enough to authorize access to it; without this, one
// student could read another's conversation (or a student could read a
// teacher's) just by guessing or observing a uuid.
export async function getOwnedSession(sessionId: string, classId: string, ownerCode: string): Promise<{ id: string } | null> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('chat_sessions')
    .select('id')
    .eq('id', sessionId)
    .eq('class_id', classId)
    .eq('owner_code', ownerCode)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { id: string } | null;
}

// Already-scrubbed, in order — safe to resend directly as multi-turn
// history to either provider without re-scrubbing.
export async function getSessionHistory(sessionId: string): Promise<ChatTurn[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('chat_messages')
    .select('role, content')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content as string }));
}

export interface NewMessage {
  role: 'user' | 'assistant';
  content: string;
  model?: 'claude' | 'gpt4';
  topic?: string | null;
  struggling?: boolean;
  materialId?: string | null;
  problemLabel?: string | null;
}

export async function appendMessage(sessionId: string, message: NewMessage): Promise<void> {
  const db = createAdminClient();
  const { error } = await db.from('chat_messages').insert({
    session_id: sessionId,
    role: message.role,
    content: message.content,
    model: message.model ?? null,
    topic: message.topic ?? null,
    struggling: message.struggling ?? false,
    material_id: message.materialId ?? null,
    problem_label: message.problemLabel ?? null,
  });
  if (error) throw new Error(error.message);
  await db.from('chat_sessions').update({ updated_at: new Date().toISOString() }).eq('id', sessionId);
}

export async function setSessionTitle(sessionId: string, title: string): Promise<void> {
  const db = createAdminClient();
  const { error } = await db.from('chat_sessions').update({ title }).eq('id', sessionId);
  if (error) throw new Error(error.message);
}

// "Which file are we talking about" for this conversation — set once at
// creation (createSession above), from whatever main section happened
// to be selected on the very first message, and never updated or read
// again until now. That's the actual bug behind "I have no ability to
// see course material" for a plain followup like "let's do question 5":
// attachments are per-message by design (Composer.tsx clears them after
// send), so once a conversation moves a few turns past the message that
// actually had something attached, there was nothing left anywhere —
// client or server — remembering what file this session was even about.
export async function getSessionSection(sessionId: string): Promise<string | null> {
  const db = createAdminClient();
  const { data, error } = await db.from('chat_sessions').select('attached_section_id').eq('id', sessionId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.attached_section_id as string | null) ?? null;
}

export async function updateSessionSection(sessionId: string, sectionId: string): Promise<void> {
  const db = createAdminClient();
  const { error } = await db.from('chat_sessions').update({ attached_section_id: sectionId }).eq('id', sessionId);
  if (error) throw new Error(error.message);
}

export interface DisplayMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string; // still scrubbed — caller unscrubs for display
}

// Same rows as getSessionHistory but with ids (React keys) — used when
// reopening a past conversation, not for rebuilding model input.
export async function getSessionMessagesForDisplay(sessionId: string): Promise<DisplayMessage[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('chat_messages')
    .select('id, role, content')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((m) => ({ id: m.id as string, role: m.role as 'user' | 'assistant', content: m.content as string }));
}

export async function listSessionsForOwner(classId: string, ownerCode: string): Promise<ChatSessionSummary[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('chat_sessions')
    .select('id, title, updated_at')
    .eq('class_id', classId)
    .eq('owner_code', ownerCode)
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((s) => ({ id: s.id as string, title: s.title as string | null, updatedAt: s.updated_at as string }));
}
