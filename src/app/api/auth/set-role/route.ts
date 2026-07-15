import { NextResponse } from 'next/server';
import { createClient } from '@/lib/identity/server';
import { createAdminClient } from '@/lib/identity/admin';
import { detectAccountType } from '@/lib/auth';

// Assigns the permission-bearing `type` claim (student/educator) to the
// caller's own account. Derives the target user from their own session
// cookie — never from client-supplied input — then writes app_metadata
// with the service-role key, since app_metadata cannot be self-edited.
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const type = detectAccountType(user.email);
  const admin = createAdminClient();
  const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { type },
  });

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({ type });
}
