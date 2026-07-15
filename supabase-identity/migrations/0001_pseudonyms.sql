-- Email <-> pseudonym mapping. Identity project only — see invariant 1
-- in claude/CLAUDE.md. Never queried from the main app project, the RAG
-- pipeline, or any LLM adapter.
--
-- A fresh code is minted per enrollment (not one reused code per
-- student across all their classes), so the same student's activity in
-- two different classes can't be correlated via a shared code.

create extension if not exists pgcrypto;

create table if not exists public.pseudonyms (
  code text primary key,
  email text not null,
  class_id uuid not null,
  created_at timestamptz not null default now()
);

create index if not exists pseudonyms_email_idx on public.pseudonyms (email);

-- RLS enabled with no policies: only src/lib/identity/admin.ts
-- (service-role) ever touches this table.
alter table public.pseudonyms enable row level security;
