import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { HttpError, readJson, requestJson } from '../../shared/api/getJson';
import {
  fetchPrivate, privateJson, SESSION_CHANNEL, SessionContext, userKey,
  type Credentials, type PasswordChange, type Session, type SessionScope, type UsernameChange,
} from './SessionContext';

interface AuthenticatedSession {
  scope: SessionScope;
  session: Session;
  controller: AbortController;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const current = useRef<AuthenticatedSession | null>(null);
  const verification = useRef<AbortController | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const changing = useRef(false);
  const [authenticated, setAuthenticated] = useState<AuthenticatedSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [passwordChanged, setPasswordChanged] = useState(false);

  const clear = useCallback(() => {
    const previous = current.current;
    if (!previous) return;
    current.current = null;
    previous.controller.abort();
    const queryKey = userKey(previous.session.user_id);
    void client.cancelQueries({ queryKey });
    client.removeQueries({ queryKey });
    setAuthenticated(null);
  }, [client]);

  const broadcast = useCallback(() => channel.current?.postMessage('session-changed'), []);

  const accept = useCallback((session: Session, recheck: () => void) => {
    const previous = current.current;
    if (previous && previous.session.csrf_token === session.csrf_token) {
      if (previous.session.username !== session.username || previous.session.expires_at !== session.expires_at) {
        const updated = { ...previous, session };
        current.current = updated;
        setAuthenticated(updated);
      }
      return;
    }
    clear();
    const controller = new AbortController();
    const scope: SessionScope = {
      session: { user_id: session.user_id, csrf_token: session.csrf_token },
      signal: controller.signal,
      invalidate: () => {
        if (controller.signal.aborted) return;
        clear();
        broadcast();
        recheck();
      },
    };
    const next = { scope, session, controller };
    current.current = next;
    setPasswordChanged(false);
    setAuthenticated(next);

  }, [clear, broadcast]);

  const verify = useCallback(async function verify(discard = false) {
    if (changing.current) return;
    if (discard) clear();
    verification.current?.abort();
    const request = new AbortController();
    verification.current = request;
    setChecking(true);
    setError('');
    try {
      const session = await requestJson<Session>('/api/session', {
        cache: 'no-store', signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
      });
      if (request.signal.aborted) return;
      const previous = current.current?.session;
      accept(session, () => { void verify(); });
      if (previous && previous.csrf_token !== session.csrf_token) broadcast();
      return session;
    } catch (failure) {
      if (request.signal.aborted) return;
      const hadSession = Boolean(current.current);
      clear();
      if (failure instanceof HttpError && failure.status === 401) {
        if (hadSession) broadcast();
        return null;
      } else {
        setError('暂时无法确认登录状态，请重试。');
      }
    } finally {
      if (!request.signal.aborted) {
        verification.current = null;
        setChecking(false);
      }
    }
  }, [accept, broadcast, clear]);

  useEffect(() => {
    const connection = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SESSION_CHANNEL);
    channel.current = connection;
    const changed = ({ data }: MessageEvent) => {
      const userId = current.current?.session.user_id;
      if (data === 'session-changed' || (userId && data?.disabledUserId === userId)) {
        void verify(true);
      } else if (userId && data?.updatedUserId === userId) {
        void verify();
      }
    };
    const visible = () => {
      if (document.visibilityState === 'visible') void verify();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) void verify(true);
    };
    connection?.addEventListener('message', changed);
    window.addEventListener('pageshow', restored);
    document.addEventListener('visibilitychange', visible);
    void verify();
    return () => {
      connection?.close();
      channel.current = null;
      verification.current?.abort();
      window.removeEventListener('pageshow', restored);
      document.removeEventListener('visibilitychange', visible);
      clear();
    };
  }, [clear, verify]);

  const scope = authenticated?.scope ?? null;
  const session = authenticated?.session ?? null;
  const expiresAt = session?.expires_at;
  useEffect(() => {
    if (!scope || !expiresAt) return;
    const expiry = Date.parse(expiresAt);
    if (!Number.isFinite(expiry)) return;
    const timer = window.setTimeout(() => scope.invalidate(), Math.max(0, expiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [scope, expiresAt]);

  async function login(credentials: Credentials) {
    if (changing.current) return;
    changing.current = true;
    verification.current?.abort();
    let failure: unknown;
    try {
      await requestJson<Session>('/api/session', {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
      });
    } catch (issue) {
      failure = issue;
    } finally {
      changing.current = false;
    }
    if (failure instanceof HttpError && [401, 403, 422].includes(failure.status)) {
      setChecking(false);
      setError('');
      throw failure;
    }
    // The cookie may have changed even if the response was lost. Recheck it
    // rather than opening private data from the login response body.
    broadcast();
    const confirmed = await verify();
    if (!confirmed && failure) throw failure;
    if (confirmed === null) throw new Error('未能确认登录，请重试。');
  }

  async function logout() {
    const previous = current.current?.session;
    if (!previous || changing.current) return;
    changing.current = true;
    verification.current?.abort();
    clear();
    setChecking(true);
    let failed: boolean;
    try {
      const response = await fetch('/api/session', {
        method: 'DELETE', cache: 'no-store', signal: AbortSignal.timeout(15000),
        headers: { 'X-CSRF-Token': previous.csrf_token },
      });
      failed = !response.ok && response.status !== 401;
    } catch {
      failed = true;
    } finally {
      changing.current = false;
    }
    broadcast();
    const confirmed = await verify();
    if (failed && confirmed) setError('未能退出登录，请重试。');
  }

  async function changeUsername(credentials: UsernameChange) {
    const active = current.current?.scope;
    if (!active) throw new Error('请重新登录。');
    await privateJson<Session>(active, '/api/session/username', {
      method: 'PATCH', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
    });
    channel.current?.postMessage({ updatedUserId: active.session.user_id });
    await verify();
  }

  async function changePassword(credentials: PasswordChange) {
    const active = current.current?.scope;
    if (!active) throw new Error('请重新登录。');
    try {
      const response = await fetchPrivate(active, '/api/session/password', {
        method: 'PUT', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
      });
      if (!response.ok) await readJson(response);
    } catch (failure) {
      if (!(failure instanceof HttpError) && !active.signal.aborted) {
        broadcast();
        void verify();
      }
      throw failure;
    }
    setPasswordChanged(true);
    if (current.current?.scope === active) clear();
    broadcast();
    await verify();
  }

  return <SessionContext.Provider value={{
    scope, session, checking, error, passwordChanged,
    refresh: () => { void verify(); }, login, logout, changeUsername, changePassword,
  }}>{children}</SessionContext.Provider>;
}
