import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

// For Route Handlers / Server Components only. Reads the caller's own
// session from cookies — no elevated privileges. See admin.ts for
// service-role access.
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_IDENTITY_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_IDENTITY_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Called from a Server Component render — ignorable since
            // middleware refreshes the session on every request.
          }
        },
      },
    }
  );
}
