-- The course's term start date — an anchor for resolving relative
-- schedule references in uploaded materials (e.g. a syllabus saying
-- "due at the end of week 2") into real calendar dates. Nullable and
-- teacher-set via Course settings; nothing currently computes from it
-- automatically, this just gives that future work a place to read from.
alter table public.classes add column if not exists start_date date;
