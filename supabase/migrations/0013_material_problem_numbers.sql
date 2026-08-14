-- Ingestion enumeration (topics + problem sets) — "topics text[]" on
-- materials already existed since 0002_materials.sql but was dead
-- schema, never populated by any code path (confirmed by grep before
-- writing this). This adds its problem-set counterpart and both get
-- wired up together in the same classifyAndReview call (pipeline.ts) —
-- deliberately not a new table: a plain array matches the existing
-- topics column's own level of simplicity, not a richer per-problem
-- metadata model.
alter table public.materials
  add column if not exists problem_numbers integer[];
