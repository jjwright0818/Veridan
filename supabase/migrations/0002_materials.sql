-- Real content ingestion: sections/materials replace the DEMO_SECTIONS
-- mock, plus the two-table chunk split that enforces access = 'Hidden'
-- as a physical exclusion (never queried by chat/retrieval code), not a
-- column filter. See claude/CLAUDE.md invariant 2.

create extension if not exists vector;

create table if not exists public.sections (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  taught_date date,
  position integer not null default 0,
  prerequisites jsonb not null default '[]'::jsonb, -- array of section ids
  created_at timestamptz not null default now()
);

create index if not exists sections_class_id_idx on public.sections (class_id);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections(id) on delete cascade,
  name text not null,
  type text not null default 'Homework',
  content text, -- full extracted transcription, used for chunking
  due_date date,
  opens_date date,
  closes_date date,
  access text not null default 'Hidden' check (access in ('Students', 'Bot only', 'Hidden')),
  position integer not null default 0,
  storage_path text not null,
  mime_type text not null,
  file_size integer not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'indexed', 'failed')),
  topics text[],
  reviewed_at timestamptz, -- null = AI estimate, unreviewed by teacher
  created_at timestamptz not null default now()
);

create index if not exists materials_section_id_idx on public.materials (section_id);

-- The retrievable corpus — chat/retrieval code only ever queries this one.
create table if not exists public.chunks (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  content text not null,
  embedding vector(1536),
  chunk_index integer not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- The excluded corpus — identical shape, physically separate table.
-- access = 'Hidden' materials' chunks live here instead of chunks, and
-- retrieval code should have no import path to this table at all.
create table if not exists public.chunks_hidden (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  content text not null,
  embedding vector(1536),
  chunk_index integer not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists chunks_material_id_idx on public.chunks (material_id);
create index if not exists chunks_hidden_material_id_idx on public.chunks_hidden (material_id);

-- RLS enabled, no policies — same as classes/enrollments. Everything is
-- server-mediated through src/lib/db/admin.ts (service-role).
alter table public.sections enable row level security;
alter table public.materials enable row level security;
alter table public.chunks enable row level security;
alter table public.chunks_hidden enable row level security;
