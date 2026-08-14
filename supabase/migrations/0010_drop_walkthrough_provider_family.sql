-- Single canonical walkthrough (cost refactor Phase 1) — collapses
-- problem_walkthroughs from being keyed per (material, problem, provider
-- family) down to per (material, problem) only. Generation always runs
-- on Sonnet going forward (src/lib/chat/walkthrough.ts's
-- generateWalkthrough hardcodes 'claude' now), so a per-family cache
-- entry no longer reflects a real difference in who generated it — it
-- was only ever there because both Sonnet and Terra used to generate
-- their own version. Delivery (which model actually talks to the
-- student) is unaffected by this migration; it still branches on the
-- student's picked model exactly as before, it just reads from one
-- shared cached walkthrough instead of a family-specific one.
--
-- DESTRUCTIVE — run against a snapshot/backup first. The dedupe step
-- below deletes rows; it cannot be undone by re-running this file.

-- 1. Dedupe: keep only the newest row per (material_id, problem_number),
--    across whatever provider_family values exist today. Any
--    walkthrough_progress rows pointing at a deleted duplicate are
--    cleaned up automatically via its existing ON DELETE CASCADE on
--    walkthrough_id (0007_walkthroughs_and_rate_limits.sql) — no manual
--    cleanup needed here.
delete from public.problem_walkthroughs pw
using (
  select id, row_number() over (
    partition by material_id, problem_number
    order by created_at desc
  ) as rn
  from public.problem_walkthroughs
) ranked
where pw.id = ranked.id and ranked.rn > 1;

-- 2. Drop whatever the old (material_id, problem_number, provider_family)
--    unique constraint is actually named — found by column membership
--    rather than a guessed name, since Postgres silently truncates long
--    auto-generated constraint names and this one is long enough to hit
--    that (identifier limit is 63 bytes).
do $$
declare
  r record;
begin
  for r in
    select distinct con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any(con.conkey)
    where rel.relname = 'problem_walkthroughs'
      and con.contype = 'u'
      and att.attname = 'provider_family'
  loop
    execute format('alter table public.problem_walkthroughs drop constraint %I', r.conname);
  end loop;
end $$;

-- 3. Drop the column itself (its own check constraint goes with it).
alter table public.problem_walkthroughs drop column if exists provider_family;

-- 4. New, narrower unique key — safe post-dedupe, since step 1 already
--    guarantees at most one row per (material_id, problem_number).
alter table public.problem_walkthroughs
  add constraint problem_walkthroughs_material_problem_key unique (material_id, problem_number);
