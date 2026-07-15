-- Classes + enrollments. Main app project only — no email, no identity
-- project user ids for students (see invariant 1 in claude/CLAUDE.md).
--
-- `classes.owner_id` stores the teacher's identity-project Supabase Auth
-- user id directly. This is not a privacy violation: it's an opaque uuid,
-- not an email, and FERPA protects student education records, not
-- teacher identity — so teachers don't go through the pseudonym system.
--
-- `enrollments.student_code` is the opaque per-enrollment pseudonym.
-- The email <-> code mapping lives ONLY in the identity project's
-- `pseudonyms` table (supabase-identity/migrations/0001_pseudonyms.sql).
-- This table never sees a student's email.

create extension if not exists pgcrypto;

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  subject text not null,
  code text not null unique,
  owner_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_code text not null unique,
  joined_at timestamptz not null default now()
);

create index if not exists enrollments_class_id_idx on public.enrollments (class_id);

-- RLS enabled with no policies: the anon key has zero access to these
-- tables. All reads/writes are server-mediated through
-- src/lib/db/admin.ts (service-role), with authorization enforced in the
-- Next.js API routes under src/app/api/classes/.
alter table public.classes enable row level security;
alter table public.enrollments enable row level security;
