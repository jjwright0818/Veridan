-- Per-turn debug trace for the Phase 2 router merge — llm_usage (0009)
-- only captures cost (tokens), not behavior, which is useless for
-- diagnosing the actual novel mechanism in this phase: tool-calling
-- (open_problem/advance_step) has never existed in this codebase before.
-- Without this, a bug found during live testing (e.g. a student sees a
-- later step's content before earning it) has no way to be traced back
-- to which branch fired, what tool calls happened, or what the step
-- state was before/after — this table exists to make that traceable.
--
-- Deliberately lean: tool_calls stores short result summaries, not full
-- tool-result content (which can be large windowed step text) — this is
-- a debug trace, not a durable audit log or a second copy of chat state.
create table if not exists public.chat_turn_trace (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  -- Which path this turn took: 'ordinary_chat' (no walkthrough active or
  -- opened), 'walkthrough_delivery' (one active going in or opened via
  -- open_problem mid-turn), 'problem_not_found' (deterministic reply,
  -- zero model calls), 'off_topic' (deterministic template after a
  -- model call flagged onTopic: false).
  branch text not null,
  -- [{ name: 'open_problem' | 'advance_step', args: {...}, result: '<short summary>' }, ...]
  tool_calls jsonb not null default '[]'::jsonb,
  step_before integer,
  step_after integer,
  on_topic boolean,
  needs_escalation boolean not null default false,
  problem_complete boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists chat_turn_trace_session_idx on public.chat_turn_trace (session_id, created_at);

-- RLS enabled, no policies — same as every other main-project table.
alter table public.chat_turn_trace enable row level security;
