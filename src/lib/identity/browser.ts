import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_IDENTITY_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_IDENTITY_SUPABASE_ANON_KEY!
  );
}
