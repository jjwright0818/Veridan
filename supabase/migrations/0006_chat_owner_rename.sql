-- Teacher and student chat should behave identically for now (per
-- direct instruction) — the teacher's "try it as a student" preview
-- previously never persisted at all (Step 3.2/3.9's original scoping).
-- "student_code" was never accurate for a teacher-owned row anyway, so
-- rename to owner_code: a student's pseudonym, or a teacher's raw
-- identity-project user id. Teachers aren't pseudonymized (Step 1.2) —
-- their own id isn't FERPA-sensitive the way a student's would be, so
-- storing it directly here is consistent with how classes.owner_id
-- already works.
alter table public.chat_sessions rename column student_code to owner_code;
alter index if exists chat_sessions_class_student_idx rename to chat_sessions_class_owner_idx;

-- Distinguishes real student sessions from teacher preview sessions —
-- needed so the "recurring struggles" teacher insight (src/lib/chat/insights.ts)
-- never counts a teacher's own testing conversation as a student
-- struggling. Existing rows (all student, since teacher chats were never
-- persisted before this migration) default correctly.
alter table public.chat_sessions add column if not exists owner_role text not null default 'student' check (owner_role in ('student', 'teacher'));
