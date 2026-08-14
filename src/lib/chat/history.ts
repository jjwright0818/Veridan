import { createAdminClient } from '@/lib/db/admin';
import type { ChatTurn } from '@/lib/llm/chat';
import { stripLoneSurrogates } from '@/lib/chat/sanitize';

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
// history to either provider without re-scrubbing. Carries each turn's
// material_id/problem_label attribution (stamped at persistence time,
// route.ts) alongside role/content — chatComplete only needs the plain
// {role, content} shape (full session continuity is the point of
// ordinary chat), but walkthrough delivery uses the attribution to keep
// its own history scoped to the problem it's actually delivering (see
// scopeHistoryToWalkthrough, walkthrough.ts) rather than resending a
// session's entire transcript — including other problems and asides —
// on every single delivery call.
export interface AttributedChatTurn extends ChatTurn {
  materialId: string | null;
  problemLabel: string | null;
}

export async function getSessionHistory(sessionId: string): Promise<AttributedChatTurn[]> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('chat_messages')
    .select('role, content, material_id, problem_label')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: m.content as string,
    materialId: m.material_id as string | null,
    problemLabel: m.problem_label as string | null,
  }));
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
  // Defensive: a lone UTF-16 surrogate half in model-generated content
  // (rare, but a real decoding artifact — this app generates heavy
  // LaTeX/math-symbol content) is rejected outright by Postgres/
  // PostgREST. Sanitize before it ever reaches the insert. See
  // sanitize.ts.
  const { error } = await db.from('chat_messages').insert({
    session_id: sessionId,
    role: message.role,
    content: stripLoneSurrogates(message.content),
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

// Chat mode redesign, Step 2 — the explicit pointer that replaced
// getActiveProgressForSession's old "most recently updated
// walkthrough_progress row" heuristic (src/lib/chat/walkthrough.ts).
// null is unambiguously "ordinary chat mode"; a walkthrough id is
// unambiguously "this session is in delivery mode for that walkthrough
// right now" — no inference from row timestamps needed anywhere.
export async function getActiveWalkthroughId(sessionId: string): Promise<string | null> {
  const db = createAdminClient();
  const { data, error } = await db.from('chat_sessions').select('active_walkthrough_id').eq('id', sessionId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.active_walkthrough_id as string | null) ?? null;
}

export async function setActiveWalkthroughId(sessionId: string, walkthroughId: string | null): Promise<void> {
  const db = createAdminClient();
  const { error } = await db.from('chat_sessions').update({ active_walkthrough_id: walkthroughId }).eq('id', sessionId);
  if (error) throw new Error(error.message);
}

// Ordered, already-verified problems named in one message but not
// opened yet (open_problem now accepts multiple numbers — see
// src/lib/rag/prompt.ts). Full-replace semantics, same as this file's
// other single-column jsonb-shaped fields — callers read, mutate the
// array in memory, and write the whole thing back.
export interface QueuedProblem {
  materialId: string;
  problemNumber: number;
}

export async function getQueuedProblems(sessionId: string): Promise<QueuedProblem[]> {
  const db = createAdminClient();
  const { data, error } = await db.from('chat_sessions').select('queued_problems').eq('id', sessionId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.queued_problems as QueuedProblem[] | null) ?? [];
}

export async function setQueuedProblems(sessionId: string, queue: QueuedProblem[]): Promise<void> {
  const db = createAdminClient();
  const { error } = await db.from('chat_sessions').update({ queued_problems: queue }).eq('id', sessionId);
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
