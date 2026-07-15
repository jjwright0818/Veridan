import { createClient as createIdentityClient } from '@/lib/identity/server';
import { findClassIdsForEmail, findExistingCode } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';

export interface ClassAccess {
  userId: string;
  role: 'teacher' | 'student';
  // What chat history persistence keys on (supabase/migrations/0005_chat_history.sql,
  // 0006_chat_owner_rename.sql) — a student's pseudonym, or a teacher's
  // raw identity-project user id for their own preview chats. Teachers
  // aren't pseudonymized (Step 1.2); their own id isn't FERPA-sensitive
  // the way a student's would be, so storing it directly is consistent
  // with how classes.owner_id already works. Teacher and student chat
  // are meant to behave identically for now (Step 3.10) — this is why
  // both roles get a real, non-null owner code.
  ownerCode: string;
}

// Chat access check — a teacher (previewing their own class) or an
// enrolled student, nothing else. Same cross-project bridge already used
// for the roster: the main project says who owns the class, the identity
// project says which classes this email is enrolled in — neither project
// alone has enough to answer "can this person chat here," by design.
export async function requireClassAccess(classId: string): Promise<ClassAccess | null> {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user || !user.email) return null;

  const db = createDbAdmin();
  const { data: klass } = await db.from('classes').select('owner_id').eq('id', classId).maybeSingle();
  if (!klass) return null;
  if (klass.owner_id === user.id) return { userId: user.id, role: 'teacher', ownerCode: user.id };

  const enrolledClassIds = await findClassIdsForEmail(user.email);
  if (enrolledClassIds.includes(classId)) {
    const studentCode = await findExistingCode(user.email, classId);
    // Enrolled but no pseudonym on record shouldn't happen (issued at
    // join time) — fail closed rather than proceed with an inconsistent
    // owner reference.
    if (!studentCode) return null;
    return { userId: user.id, role: 'student', ownerCode: studentCode };
  }

  return null;
}
