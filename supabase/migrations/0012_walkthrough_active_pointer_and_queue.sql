-- Chat mode redesign, Step 2 — replaces the old "whichever
-- walkthrough_progress row was most recently updated" heuristic
-- (getActiveProgressForSession, src/lib/chat/walkthrough.ts) with an
-- explicit pointer. The heuristic broke as soon as a session could
-- touch more than one problem and then leave one of them: exiting
-- problem 7 after having earlier touched problem 5 would silently fall
-- back to problem 5 (still the second-most-recently-updated row)
-- instead of returning to ordinary chat. A single nullable pointer has
-- no such ambiguity — null is unambiguously "ordinary chat mode."
--
-- walkthrough_progress rows are unchanged and keep tracking per-problem
-- step history regardless of which one (if any) is currently active —
-- this column is purely about "which one is the session in right now,"
-- not "which ones has it ever touched."
alter table public.chat_sessions
  add column if not exists active_walkthrough_id uuid references public.problem_walkthroughs(id) on delete set null;

-- Ordered queue of problems named in one message but not yet opened
-- (open_problem now accepts multiple numbers — src/lib/rag/prompt.ts).
-- Array of {materialId, problemNumber}, resolved/verified at enqueue
-- time via the same verifyProblemNumber check every other problem
-- reference goes through — never an unverified raw number sitting in
-- the queue waiting to be trusted later.
alter table public.chat_sessions
  add column if not exists queued_problems jsonb not null default '[]'::jsonb;
