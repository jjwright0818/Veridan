-- Real multi-tenant "organization" concept. Two role-scoped codes
-- (teacher_code, student_code) let a signup determine app_metadata.type
-- (and organization_id) directly from which code was presented, instead
-- of guessing from email domain — see src/lib/auth.ts's
-- detectAccountType, which is UNCHANGED and remains the fallback for the
-- pre-existing global SIGNUP_ACCESS_KEY signup path
-- (src/app/api/auth/verify-signup-key/route.ts). This table is purely
-- additive; accounts/classes that predate it have organization_id = null
-- throughout and are unaffected. Role/org assignment itself happens in
-- src/app/api/auth/set-role/route.ts; code matching lives in
-- src/lib/org/codes.ts.
--
-- Provisioned only via scripts/create-organization.ts (founder-run, no
-- web UI — out of scope per the feature spec).
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  teacher_code text not null unique,
  student_code text not null unique,
  created_at timestamptz not null default now()
);

-- Nullable: an unscoped class (created by an account with no
-- organization_id, i.e. the pre-existing global-key signup path) is
-- exactly today's behavior. Scoped classes are stamped with their
-- creating teacher's own organization_id at creation time
-- (src/app/api/classes/route.ts) and joins are rejected across a
-- mismatched organization_id (src/app/api/classes/join/route.ts) —
-- both only when the account in question actually has one.
alter table public.classes
  add column if not exists organization_id uuid references public.organizations(id);

create index if not exists classes_organization_id_idx on public.classes (organization_id);

-- RLS enabled with no policies, matching every other main-app-project
-- table (see 0001_classes.sql): the anon key has zero access to this
-- table. All reads/writes are server-mediated through service-role
-- clients (src/lib/db/admin.ts), with authorization enforced in the
-- Next.js route handlers / scripts that use it.
alter table public.organizations enable row level security;
