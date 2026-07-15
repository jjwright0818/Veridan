-- Adds student display name to the pseudonym mapping, so the teacher's
-- roster view (GET /api/classes/[id]/roster) can show real names without
-- a second lookup against auth.users. Still identity-project-only —
-- never synced to the main app DB, RAG pipeline, or any LLM adapter.

alter table public.pseudonyms add column if not exists name text;
