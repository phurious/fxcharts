'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RequestError, requestJson, setClientAuth } from '@/lib/hooks';
import { useWorkspace, workspaceCacheKey } from '@/lib/store';
import { SessionRequest } from '@/lib/session-request';
import { recordFeatureEventOnce } from '@/lib/feature-analytics';
import { clearDrawingCache } from '@/lib/drawing-cache';
import { googleAuthError } from '@/lib/google-auth';
import { GoogleSignIn } from './google-sign-in';
import type { User } from '@/lib/types';
import { WorkspaceApp } from './workspace-app';
import { Modal } from './modal';
import { randomId } from '@/lib/uuid';

type AccountSession = { user: User; csrfToken: string };
type SessionResponse = (AccountSession | { user: null }) & { backend?: 'sqlite' | 'supabase' };

export function AccountApp() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [backend, setBackend] = useState<'sqlite'|'supabase'>('sqlite');
  const identity = useRef<User | null>(null);
  const mounted = useRef(false);
  const revision = useRef(0);
  const loggingOut = useRef(false);
  const sessionRequest = useRef<SessionRequest<SessionResponse> | null>(null);
  if (!sessionRequest.current) sessionRequest.current = new SessionRequest(
    signal => requestJson<SessionResponse>('/api/auth/session', { signal }),
  );
  const apply = useCallback((session: AccountSession | null) => {
    // Invalidate checks started before a login, logout or account change.
    revision.current++;
    sessionRequest.current?.cancel();
    if (identity.current?.id !== session?.user.id) useWorkspace.getState().reset();
    identity.current = session?.user ?? null;
    setClientAuth(session ? { userId: session.user.id, csrfToken: session.csrfToken } : null);
    setUser(session?.user ?? null); setError(null); setChecking(false); setReady(true);
    if (session) setSignInOpen(false);
  }, []);
  const refresh = useCallback(async () => {
    if (!mounted.current || loggingOut.current) return;
    const startedAtRevision = revision.current;
    setChecking(true);
    try {
      const session = await sessionRequest.current!.run();
      if (mounted.current && revision.current === startedAtRevision) {
        setBackend(session.backend ?? 'sqlite');
        apply(session.user ? session as AccountSession : null);
      }
    } catch (cause) {
      if (!mounted.current || revision.current !== startedAtRevision || (cause instanceof Error && cause.name === 'AbortError')) return;
      setError(cause instanceof Error ? cause.message : 'Cannot connect to account service');
      setChecking(false);
      setReady(true);
    }
  }, [apply]);
  useEffect(() => {
    // Count entering the workspace, including direct organic landings. Account
    // restoration/remounting must not count another visit in this document.
    recordFeatureEventOnce('chart_view', 'workspace');
    mounted.current = true;
    const url = new URL(window.location.href), message = googleAuthError(url.searchParams.get('auth_error'));
    if (message) { setOauthError(message); setSignInOpen(true); url.searchParams.delete('auth_error'); window.history.replaceState(null, '', url); }
    void refresh();
    const expired = () => { apply(null); void refresh(); };
    const focused = () => { if (document.visibilityState === 'visible') void refresh(); };
    const changed = (e: StorageEvent) => {
      if (e.key === 'firstchartview-account-event') { apply(null); void refresh(); }
    };
    window.addEventListener('firstchartview-session-expired', expired);
    window.addEventListener('focus', focused);
    window.addEventListener('pageshow', focused);
    window.addEventListener('online', focused);
    document.addEventListener('visibilitychange', focused);
    window.addEventListener('storage', changed);
    const timer = setInterval(focused, 30000);
    return () => {
      mounted.current = false;
      revision.current++;
      sessionRequest.current?.cancel();
      clearInterval(timer);
      window.removeEventListener('firstchartview-session-expired', expired);
      window.removeEventListener('focus', focused);
      window.removeEventListener('pageshow', focused);
      window.removeEventListener('online', focused);
      document.removeEventListener('visibilitychange', focused);
      window.removeEventListener('storage', changed);
      setClientAuth(null);
      useWorkspace.getState().reset();
    };
  }, [refresh, apply]);
  function publishChange() { try { localStorage.setItem('firstchartview-account-event', randomId()); } catch { /* Focus/polling also reconcile sessions. */ } }
  async function logout() {
    loggingOut.current = true;
    revision.current++;
    sessionRequest.current?.cancel();
    setChecking(false);
    try {
      try { await requestJson('/api/auth/logout', { method: 'POST' }); }
      catch (cause) { if (!(cause instanceof RequestError && cause.status === 401)) throw cause; }
      if (identity.current) { clearDrawingCache(identity.current.id); try { localStorage.removeItem(workspaceCacheKey(identity.current.id)); } catch { /* Optional browser cache. */ } }
      apply(null); publishChange();
    } finally { loggingOut.current = false; }
  }
  // Public charts can load immediately; private caches require a verified user.
  return <><WorkspaceApp key={user?.id ?? 'guest'} user={user} accountReady={ready} onLogout={logout} onSignIn={() => setSignInOpen(true)} />{signInOpen && <Modal title="Sign in to save your workspace" onClose={() => setSignInOpen(false)}>
    {checking && (!ready || error) ? <div className="form-body"><p role="status" className="muted">Checking your session…</p></div> : error ? <div className="form-body"><p role="alert" className="form-error">{error}</p><button className="primary-button" onClick={() => void refresh()}>Retry connection</button></div> : <AccountForm embedded backend={backend} initialError={oauthError} onAuthenticated={session => { apply(session); publishChange(); }} />}
  </Modal>}</>;
}

export function AccountForm({ embedded = false, initialError }: { onAuthenticated: (session: AccountSession) => void; embedded?: boolean; backend?: 'sqlite' | 'supabase'; initialError?: string | null }) {
  return <GoogleSignIn embedded={embedded} initialError={initialError} />;
}
