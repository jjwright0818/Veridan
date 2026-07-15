import type { SupabaseClient, User } from '@supabase/supabase-js';
import { createClient } from './browser';
import type { AuthUser } from '@/lib/auth';

export interface AuthResult {
  user: AuthUser | null;
  error: string | null;
  pendingConfirmation?: boolean;
}

function mapSupabaseUser(user: User | null | undefined): AuthUser | null {
  if (!user || !user.email) return null;
  // Fail closed: an account with no assigned role is treated as a student,
  // never as an educator, until /api/auth/set-role has run.
  const type = user.app_metadata?.type === 'educator' ? 'educator' : 'student';
  const firstName = (user.user_metadata?.firstName as string | undefined) || null;
  const lastName = (user.user_metadata?.lastName as string | undefined) || null;
  const nickname = (user.user_metadata?.nickname as string | undefined) || null;
  // Derived display name — firstName/lastName once set via Settings,
  // falling back to the single `name` field signup still collects (or
  // the email prefix) for accounts that predate the split.
  const name =
    firstName || lastName
      ? [firstName, lastName].filter(Boolean).join(' ')
      : (user.user_metadata?.name as string | undefined) || user.email.split('@')[0];
  return { name, firstName, lastName, nickname, email: user.email, type };
}

function mapAuthError(message: string): string {
  const msg = message.toLowerCase();
  if (msg.includes('invalid login credentials')) return 'Incorrect email or password.';
  if (msg.includes('already registered') || msg.includes('already exists')) {
    return 'An account with this email already exists.';
  }
  if (msg.includes('email not confirmed')) return 'Please confirm your email before signing in.';
  if (msg.includes('password')) return 'Password must be at least 6 characters.';
  if (msg.includes('rate limit')) return 'Too many attempts. Please try again in a moment.';
  return message;
}

// app_metadata.type is service-role-only to write, so a freshly created or
// freshly restored session may not have it yet. Assign it once, then
// refresh the session so the client picks up the new claim.
async function ensureRole(supabase: SupabaseClient, user: User | null): Promise<User | null> {
  if (!user || user.app_metadata?.type) return user;
  const res = await fetch('/api/auth/set-role', { method: 'POST' });
  if (!res.ok) return user;
  const { data } = await supabase.auth.refreshSession();
  return data.session?.user ?? user;
}

export async function getSession(): Promise<AuthUser | null> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const user = await ensureRole(supabase, data.session?.user ?? null);
  return mapSupabaseUser(user);
}

export function onAuthStateChange(callback: (user: AuthUser | null) => void): () => void {
  const supabase = createClient();
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(mapSupabaseUser(session?.user));
  });
  return () => subscription.unsubscribe();
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { user: null, error: mapAuthError(error.message) };
  const user = await ensureRole(supabase, data.user);
  return { user: mapSupabaseUser(user), error: null };
}

// The access key is checked first, server-side (/api/auth/verify-signup-key)
// — see that route for why signup needs one at all. Account creation
// itself still goes through the normal public signUp() below it, so
// Supabase's own confirmation email keeps working exactly as it always
// has.
export async function signUp(email: string, password: string, name: string, accessKey: string): Promise<AuthResult> {
  const keyRes = await fetch('/api/auth/verify-signup-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessKey }),
  });
  if (!keyRes.ok) {
    const body = await keyRes.json().catch(() => ({}));
    return { user: null, error: body.error ?? 'Invalid access code.' };
  }

  const supabase = createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  });
  if (error) return { user: null, error: mapAuthError(error.message) };

  if (!data.session) {
    // Email confirmation is required on this project; app_metadata.type
    // will be assigned on first sign-in via ensureRole().
    return { user: null, error: null, pendingConfirmation: true };
  }

  const user = await ensureRole(supabase, data.user);
  return { user: mapSupabaseUser(user), error: null };
}

// firstName/lastName/nickname are plain user_metadata — not permission-
// bearing, so self-editing them client-side (rather than through a
// server route) is consistent with the existing app_metadata (service-
// role-only) vs user_metadata (self-editable) split.
export async function updateProfile(fields: {
  firstName: string;
  lastName: string;
  nickname: string;
}): Promise<{ user: AuthUser | null; error: string | null }> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.updateUser({ data: fields });
  if (error) return { user: null, error: mapAuthError(error.message) };
  return { user: mapSupabaseUser(data.user), error: null };
}

export async function signOut(): Promise<void> {
  const supabase = createClient();
  await supabase.auth.signOut();
}
