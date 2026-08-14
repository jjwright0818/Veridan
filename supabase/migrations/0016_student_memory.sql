-- Nightly batched student-memory consolidation (replaces the per-turn
-- struggling/topic fields dropped from the live chat model's output
-- earlier this session — pure telemetry with no real-time behavioral
-- effect, but also zero-signal now that it's been removed). This table
-- is a genuine MERGE target, not a log: src/lib/chat/memory.ts's
-- processMemoryConsolidationJob upserts a REVISED struggles array every
-- night (drop what's resolved, update what's still live, add what's new)
-- rather than appending forever — the explicit point being that an old,
-- resolved struggle must be droppable, not something a student can never
-- work past just because it was once recorded. See
-- src/lib/llm/prompts/consolidate-memory.ts for the merge instructions
-- given to the model, and src/lib/chat/memory.ts for the orchestration.
--
-- struggles jsonb shape (one array element per live struggle):
-- [{
--   "topic": "quotient rule differentiation",
--   "severity": "mild" | "moderate" | "severe",
--   "confidence": "low" | "medium" | "high",
--   "trend": "new" | "persisting" | "improving",
--   "firstObserved": "YYYY-MM-DD",
--   "lastObserved": "YYYY-MM-DD",
--   "evidenceNote": "short specific note",
--   "materialId": "uuid-or-null",
--   "problemLabel": "string-or-null"
-- }]
create table if not exists public.student_memory (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  owner_code text not null,
  struggles jsonb not null default '[]'::jsonb,
  teacher_summary text,
  last_consolidated_date date,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, owner_code)
);
create index if not exists student_memory_class_idx on public.student_memory (class_id);
alter table public.student_memory enable row level security;

-- One row per nightly cron submission (batch_date unique — guards a
-- retried/duplicate cron invocation from double-submitting the same
-- night's batch, same idempotency posture as rateLimit.ts's
-- recordUsage/recordGeneration catching 23505 as "already recorded").
create table if not exists public.memory_batch_jobs (
  id uuid primary key default gen_random_uuid(),
  batch_date date not null unique,
  openai_batch_id text not null,
  student_count integer not null,
  status text not null default 'validating',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.memory_batch_jobs enable row level security;
