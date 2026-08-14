-- Batch generation, Step 1 — a teacher-confirmed gate on the detected
-- topics/problem_numbers (0013), separate from the existing OCR-review
-- gate (materials.reviewed_at). Until this is set, walkthrough access
-- for this material's problems is blocked (getOrCreateWalkthrough,
-- src/lib/chat/walkthrough.ts) and falls through to ordinary chat, the
-- same graceful fallback already used when a class hits its daily
-- generation cap — not an error, just "not available yet."
alter table public.materials
  add column if not exists problems_reviewed_at timestamptz;

-- Tracks a submitted OpenAI Batch job for one material's problem set.
-- One material can have more than one job over its life (re-submitted
-- after an edit, a partial failure retried, etc.) — no unique
-- constraint on material_id. problem_numbers is a snapshot of exactly
-- which numbers this job covers, independent of whatever
-- materials.problem_numbers says later (a teacher could edit the list
-- after submitting).
create table if not exists public.material_batch_jobs (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  openai_batch_id text not null,
  problem_numbers integer[] not null,
  -- Mirrors OpenAI's own batch status strings directly (validating,
  -- in_progress, finalizing, completed, failed, expired, cancelling,
  -- cancelled) rather than inventing a parallel enum — one less thing
  -- to keep in sync when checking status.
  status text not null default 'validating',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists material_batch_jobs_material_idx on public.material_batch_jobs (material_id);

alter table public.material_batch_jobs enable row level security;
