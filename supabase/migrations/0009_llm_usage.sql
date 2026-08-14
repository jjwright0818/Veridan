-- Per-call-site LLM usage telemetry (cost refactor Phase 0) — the actual
-- verification mechanism for every later phase's cost claims. One row per
-- outbound model call (Anthropic or OpenAI), logged from the chat.ts
-- chokepoint (chatComplete, generateWalkthroughComplete,
-- walkthroughDeliveryComplete, walkthroughEscalationComplete,
-- walkthroughRouteComplete) plus the two ingestion calls that bypass it
-- (classifyAndReview, embed — src/lib/llm/openai.ts).
--
-- Distinct from rate_limit_usage (0007) and walkthrough_generation_usage
-- (0007), which are aggregated daily counters for enforcing caps — this
-- is raw per-call telemetry for cost analysis, not a limit-enforcement
-- table, so it's never read on the hot path of a request.
create table if not exists public.llm_usage (
  id uuid primary key default gen_random_uuid(),
  -- Which orchestration function made the call (e.g. 'chatComplete',
  -- 'walkthroughDeliveryComplete', 'classifyAndReview') — not the raw
  -- provider function name, since that's already implied by `provider`
  -- + `model` together.
  call_site text not null,
  provider text not null check (provider in ('anthropic', 'openai')),
  model text not null,
  -- Nullable: ingestion calls (classifyAndReview, embed) and walkthrough
  -- generation (no session in scope, see generateWalkthroughComplete)
  -- have no session to attribute to.
  session_id uuid references public.chat_sessions(id) on delete set null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  -- cache_creation is always 0 on the OpenAI side — its Responses API
  -- only ever exposes a cache *read* count (input_tokens_details.cached_tokens),
  -- not a creation-side breakdown the way Anthropic's explicit
  -- cache_control gives us. See src/lib/llm/openai.ts's toUsage.
  cache_read_tokens integer not null default 0,
  cache_creation_tokens integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists llm_usage_call_site_idx on public.llm_usage (call_site, created_at);

-- RLS enabled, no policies — same as every other main-project table.
-- Everything is server-mediated through src/lib/db/admin.ts (service-role).
alter table public.llm_usage enable row level security;
