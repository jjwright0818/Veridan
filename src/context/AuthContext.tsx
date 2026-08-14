'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import * as identity from '@/lib/identity';
import type { AuthUser } from '@/lib/auth';

interface AuthContextValue {
  // undefined = still loading session, null = not logged in
  user: AuthUser | null | undefined;
  login: (email: string, password: string) => Promise<{ error: string | null }>;
  signup: (
    email: string,
    password: string,
    name: string,
    accessKey: string,
    tosAccepted: boolean
  ) => Promise<{ error: string | null; pendingConfirmation?: boolean }>;
  logout: () => Promise<void>;
  updateProfile: (fields: { firstName: string; lastName: string; nickname: string }) => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextValue>({
  user: undefined,
  login: async () => ({ error: null }),
  signup: async () => ({ error: null }),
  logout: async () => {},
  updateProfile: async () => ({ error: null }),
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);

  useEffect(() => {
    identity.getSession().then(setUser);
    const unsubscribe = identity.onAuthStateChange(setUser);
    return unsubscribe;
  }, []);

  async function login(email: string, password: string) {
    const result = await identity.signIn(email, password);
    if (result.user) setUser(result.user);
    return { error: result.error };
  }

  async function signup(email: string, password: string, name: string, accessKey: string, tosAccepted: boolean) {
    const result = await identity.signUp(email, password, name, accessKey, tosAccepted);
    if (result.user) setUser(result.user);
    return { error: result.error, pendingConfirmation: result.pendingConfirmation };
  }

  async function logout() {
    await identity.signOut();
    setUser(null);
  }

  async function updateProfile(fields: { firstName: string; lastName: string; nickname: string }) {
    const result = await identity.updateProfile(fields);
    if (result.user) setUser(result.user);
    return { error: result.error };
  }

  return (
    <AuthContext.Provider value={{ user, login, signup, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
