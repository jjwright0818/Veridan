-- Cached problem walkthroughs (claude/implementation.md Step 3.17) — a
-- strong model (Sonnet 5 or Terra, depending on the provider family the
-- student's picked model belongs to) solves a specific numbered problem
-- once, grounded in the teacher's own material; the result is cached and
-- reused by every student in the class who asks about the same problem,
-- not regenerated per student or per turn. A cheap model (Haiku 4.5 /
-- Luna) then handles the actual per-turn Socratic delivery, escalating
-- back to the strong model only when it's out of its depth.
--
-- This cached content is answer-key-equivalent (it's a full worked
-- solution) and gets the same treatment CLAUDE.md invariant 2 already
-- mandates for real answer keys: never embedded/indexed for retrieval —
-- there is no chunks/chunks_hidden-style split here because there's no
-- retrieval path into this table at all, only direct server-side lookup
-- by (material_id, problem_number, provider_family) — and never exposed
-- via any student-reachable GET endpoint.
create table if not exists public.problem_walkthroughs (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  problem_number integer not null,
  -- The extracted problem statement itself (via extractNumberedItem,
  -- src/lib/rag/retrieve.ts) — kept so a cache lookup can re-extract from
  -- the same static material.content and compare, a same-document
  -- consistency check rather than a cross-conversation similarity guess.
  problem_text text not null,
  -- Sonnet's and Terra's step content/citation labels for the same
  -- problem aren't guaranteed to match, so each provider family gets its
  -- own cached walkthrough rather than trying to reconcile two providers'
  -- output into one shared row — compute is still shared across every
  -- student *within* a family, which is the actual cost win.
  provider_family text not null check (provider_family in ('claude', 'gpt4')),
  -- WalkthroughStep[]: { index, title, expression, guidance, citedLabels,
  -- requiresAttempt, commonQuestions: [{trigger, guidance, citedLabels}] }.
  -- title is the only field ever shown for a step beyond the student's
  -- current one (the windowed-reveal leak-prevention mechanism) — see
  -- src/lib/chat/walkthrough.ts's buildWindowedContext.
  steps jsonb not null,
  -- { [label: string]: { materialId, materialName, excerpt } } — resolved
  -- server-side against real retrieved chunks before storage, same
  -- "never trust the model's self-reported reference" discipline as
  -- resolveMaterialReference (src/lib/llm/chat.ts).
  citations jsonb not null,
  created_at timestamptz not null default now(),
  unique (material_id, problem_number, provider_family)
);

create index if not exists problem_walkthroughs_material_idx on public.problem_walkthroughs (material_id);

-- Per-conversation progress through a cached walkthrough — a session can
-- touch more than one problem over its life, so this is keyed on the
-- pair, not a single column on chat_sessions. current_step is the
-- windowing boundary: steps up to and including this one are shown in
-- full, the next one only by title, nothing beyond that at all.
create table if not exists public.walkthrough_progress (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  walkthrough_id uuid not null references public.problem_walkthroughs(id) on delete cascade,
  current_step integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (session_id, walkthrough_id)
);

-- Per-IP daily token budget backstop (claude/implementation.md Step
-- 3.17) — checked/incremented in /api/chat/route.ts before any model
-- call. Deliberately DB-backed rather than an in-memory counter: Vercel
-- serverless functions don't share process memory across invocations,
-- so an in-process limiter would silently not work once deployed.
-- window_start is a plain date (fixed UTC-day window, not a sliding
-- window) — simplest to reason about and query; one row per IP per day.
-- Tracks OUTPUT tokens specifically, not input+output combined — output
-- is the dominant cost driver (priced several times higher per token
-- than input on both providers), so it's the more direct spend signal,
-- and it's what MAX_TOKENS_PER_IP_PER_DAY is meant to bound.
create table if not exists public.rate_limit_usage (
  id uuid primary key default gen_random_uuid(),
  ip_address text not null,
  window_start date not null,
  output_token_count integer not null default 0,
  unique (ip_address, window_start)
);

create index if not exists rate_limit_usage_ip_idx on public.rate_limit_usage (ip_address, window_start);

-- Class-wide daily cap on NEW walkthrough generation — a separate axis
-- from rate_limit_usage above, not a duplicate of it. Solving a new
-- problem (the one-time Sonnet/Terra precompute call) is a shared,
-- class-wide cost that benefits every student who ever asks about that
-- problem afterward, not a personal cost of whichever student happened
-- to ask first — so it would be unfair to charge it against that one
-- student's per-IP output budget above. This caps how many *new* problems
-- can be solved per class per day, independent of who asks; a class hitting
-- it just means that turn falls through to ordinary chat instead of the
-- cached-walkthrough path, not a blocked student. Cache *hits* never
-- touch this table at all — only real generation events do.
create table if not exists public.walkthrough_generation_usage (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  window_start date not null,
  generation_count integer not null default 0,
  unique (class_id, window_start)
);

create index if not exists walkthrough_generation_usage_class_idx on public.walkthrough_generation_usage (class_id, window_start);

-- RLS enabled, no policies — same as every other main-project table.
-- Everything is server-mediated through src/lib/db/admin.ts (service-role).
alter table public.problem_walkthroughs enable row level security;
alter table public.walkthrough_progress enable row level security;
alter table public.rate_limit_usage enable row level security;
alter table public.walkthrough_generation_usage enable row level security;
