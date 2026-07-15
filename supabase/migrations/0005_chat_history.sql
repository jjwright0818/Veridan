-- Real chat-history persistence (outline.md Phase 3 item #20 / #24) —
-- previously each message was single-turn, nothing stored or resent.
-- Owner is the student's pseudonym code (student_code), same as
-- enrollments.student_code — never the raw identity-project user id, so
-- this table stays consistent with CLAUDE.md invariant 1 (main app DB
-- never sees real identity). Teacher "try it as a student" preview chats
-- are intentionally NOT persisted here — out of scope for this pass,
-- same call made in Step 3.2.
--
-- Message content is always stored in its SCRUBBED form (placeholder
-- tokens, never a real name) — see src/lib/scrub/names.ts. This serves
-- two purposes at once: it's already in the right shape to resend to a
-- model API for multi-turn context, and it means unscrubbing (an
-- identity-project lookup) is required to ever display real text again,
-- which is the stricter, FERPA-consistent posture even though invariant
-- 1's literal wording only calls out email.

create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_code text not null,
  title text, -- generated once, from the first exchange — see src/lib/llm/chat.ts
  attached_section_id uuid references public.sections(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists chat_sessions_class_student_idx on public.chat_sessions (class_id, student_code, updated_at desc);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null, -- always scrubbed — see note above
  model text, -- 'claude' | 'gpt4', null for the user's own messages
  -- Struggle-signal tagging (outline #24 "recurring struggles" surfacing).
  -- topic is a broad concept tag ("quotient rule") for the topic-level
  -- aggregate view; material_id + problem_label are the more specific
  -- "Homework 4, Question 3" reference, when the exchange is clearly
  -- about one. material_id is validated server-side against the
  -- materials actually retrieved for that turn before being stored (a
  -- model-claimed name that doesn't match anything real is dropped, not
  -- trusted) — problem_label is best-effort free text and NOT
  -- independently verified, since materials aren't stored as discrete
  -- addressable problems.
  topic text,
  struggling boolean not null default false,
  material_id uuid references public.materials(id) on delete set null,
  problem_label text,
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_session_idx on public.chat_messages (session_id, created_at);
-- Partial index — only struggling rows matter for the teacher insight
-- query, which is the only consumer of this ordering.
create index if not exists chat_messages_struggle_idx on public.chat_messages (created_at desc) where struggling;

-- RLS enabled, no policies — same as every other main-project table.
-- Everything is server-mediated through src/lib/db/admin.ts (service-role).
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
