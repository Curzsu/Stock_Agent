import { createContext, useContext } from 'react';
import { readJson } from '../../shared/api/getJson';
import type { components } from '../../shared/api/schema';

export type Session = components['schemas']['SessionResponse'];
export type Credentials = components['schemas']['LoginRequest'];
export type UsernameChange = components['schemas']['ChangeUsernameRequest'];
export type PasswordChange = components['schemas']['ChangePasswordRequest'];
export const SESSION_CHANNEL = 'finex-session';

export interface SessionScope {
  session: Pick<Session, 'user_id' | 'csrf_token'>;
  signal: AbortSignal;
  invalidate: () => void;
}

export const SessionContext = createContext<{
  scope: SessionScope | null;
  session: Session | null;
  checking: boolean;
  error: string;
  passwordChanged: boolean;
  refresh: () => void;
  login: (credentials: Credentials) => Promise<void>;
  logout: () => Promise<void>;
  changeUsername: (credentials: UsernameChange) => Promise<void>;
  changePassword: (credentials: PasswordChange) => Promise<void>;
} | null>(null);

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('SessionProvider is required');
  return context;
}

export function usePrivateSession() {
  const { scope } = useSession();
  if (!scope) throw new Error('An active session is required');
  return scope;
}

export const userKey = (userId: string) => ['user', userId] as const;
export const historyKey = (userId: string) => [...userKey(userId), 'history'] as const;
export const taskKey = (userId: string, id: string) => [...userKey(userId), 'analysis', id] as const;

export async function fetchPrivate(scope: SessionScope, path: string, init: RequestInit = {}) {
  const signal = init.signal ? AbortSignal.any([scope.signal, init.signal]) : scope.signal;
  const headers = new Headers(init.headers);
  headers.set('X-FINEX-Session', scope.session.csrf_token);
  if (init.method && init.method !== 'GET') headers.set('X-CSRF-Token', scope.session.csrf_token);
  const response = await fetch(path, { ...init, signal, headers, cache: 'no-store' });
  signal.throwIfAborted();
  if (response.status === 401) scope.invalidate();
  return response;
}

export async function privateJson<T>(scope: SessionScope, path: string, init?: RequestInit) {
  const data = await readJson<T>(await fetchPrivate(scope, path, init));
  scope.signal.throwIfAborted();
  return data;
}
