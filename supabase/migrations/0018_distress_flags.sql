-- Real-time + nightly student-safety flag records (see AUDIT.md — an
-- audit found ZERO content moderation or crisis/distress handling
-- anywhere in this codebase; a student expressing self-harm ideation or
-- disclosing danger previously just got treated as an off-topic redirect
-- back to coursework). This table is the queryable record behind that
-- feature: every real-time and nightly distress check writes a row here,
-- confirmed or cleared, so trip-rate and false-positive rate are visible
-- later even for cases that never generated a teacher notification.
--
-- Detection tiers (src/lib/chat/distress.ts, src/lib/llm/prompts/safety-check.ts):
--   'keyword'                    - Tier A deterministic keyword match on
--                                   the student's own message. Always confirmed.
--   'model_clear'                - Tier B: the tutor turn's own structured
--                                   output set distressSignal: 'clear'. Always confirmed.
--   'model_ambiguous_confirmed'  - Tier B returned 'ambiguous'; the
--                                   standalone same-turn strong-tier
--                                   classifier (src/lib/llm/prompts/safety-check.ts)
--                                   independently confirmed real concern.
--   'model_ambiguous_cleared'    - Same standalone call, but it cleared
--                                   the read — logged for visibility only,
--                                   never notified, never shown to the student.
--   'nightly'                    - The nightly memory-consolidation batch's
--                                   own distress field (src/lib/llm/prompts/consolidate-memory.ts),
--                                   evaluated from a full day's transcript —
--                                   a backstop for cross-message context the
--                                   per-message layer never saw at all.
--
-- confirmed = true is exactly the set of rows that fired a notification
-- (see src/lib/email/send.ts's sendSupportEmail / src/lib/chat/distress.ts's
-- notifyDistressFlag) and are eligible to show as an unresolved banner on
-- the teacher dashboard. confirmed = false rows exist purely for
-- trip-rate/false-positive visibility and are never surfaced to a teacher.
create table if not exists public.distress_flags (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  -- Student's opaque pseudonym (same posture as chat_sessions.owner_code)
  -- — never an email or real name in the main app project.
  owner_code text not null,
  -- Null for the nightly path (no single triggering session) and for any
  -- row logged before a session exists.
  session_id uuid references public.chat_sessions(id) on delete set null,
  source text not null,
  confirmed boolean not null,
  -- Short excerpt of the triggering message (Tier A/B) or the nightly
  -- model's own reasoning note — never a full transcript dump.
  trigger_excerpt text,
  -- The standalone/nightly model's own stated reasoning, when applicable
  -- (never populated for the plain keyword-match tier, which has no model
  -- reasoning behind it).
  reasoning text,
  notified boolean not null default false,
  -- Teacher-facing resolution state (dashboard banner) — a confirmed flag
  -- is genuinely unresolved (and shows in the banner) until a teacher
  -- explicitly marks it handled; it never auto-clears or silently expires.
  resolved boolean not null default false,
  resolved_at timestamptz,
  -- Teacher's raw identity-project user id (classes.owner_id is stored
  -- the same un-pseudonymized way — teacher identity isn't a FERPA
  -- education record the way a student's is).
  resolved_by text,
  created_at timestamptz not null default now()
);

create index if not exists distress_flags_class_idx on public.distress_flags (class_id, created_at desc);
-- Backs the dashboard banner's exact query: unresolved, confirmed flags
-- for one class.
create index if not exists distress_flags_unresolved_idx
  on public.distress_flags (class_id)
  where confirmed and not resolved;

alter table public.distress_flags enable row level security;
