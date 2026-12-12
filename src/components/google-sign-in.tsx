'use client';
import { useState } from 'react';
import { LoaderCircle, LockKeyhole } from 'lucide-react';
import { requestJson } from '@/lib/hooks';
import { authReturnPath } from '@/lib/google-auth';

function GoogleMark() {
  return <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#4285f4" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.6-6 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.2-.1-2.4-.4-3.5Z" />
    <path fill="#ea4335" d="m6.3 14.7 6.6 4.9C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.6 8.4 6.3 14.7Z" />
    <path fill="#fbbc05" d="M12 24c0-1.6.3-3.1.9-4.4l-6.6-4.9C4.8 17.5 4 20.6 4 24c0 3.2.8 6.3 2.1 9l6.7-5.2c-.5-1.2-.8-2.5-.8-3.8Z" />
    <path fill="#34a853" d="M24 44c5.2 0 9.9-2 13.5-5.2l-6.2-5.2C29.3 35.1 26.8 36 24 36c-5.3 0-9.8-3.5-11.3-8.3L6.1 33C9.4 39.5 16.2 44 24 44Z" />
  </svg>;
}

export function GoogleSignIn({ embedded = false, initialError }: { embedded?: boolean; initialError?: string | null }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(initialError ?? null);
  const Root = embedded ? 'div' : 'main';
  async function signIn() {
    setBusy(true); setError(null);
    try {
      const value = await requestJson<{ url: string }>('/api/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ next: authReturnPath(window.location.pathname + window.location.search) }) });
      const destination = new URL(value.url);
      if (destination.protocol !== 'https:' || destination.pathname !== '/auth/v1/authorize' || destination.searchParams.get('provider') !== 'google') throw new Error('Google sign-in is unavailable. Please try again.');
      window.location.assign(destination.toString());
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Google sign-in is unavailable. Please try again.'); setBusy(false); }
  }
  return <Root className={'account-page account-google ' + (embedded ? 'account-embedded' : '')}>
    <div className="account-layout"><section className="account-form-card" aria-label="Google account access">
      <h2>Your workspace, saved</h2><p>Keep your charts, drawings, watchlists and layouts in your account.</p>
      <button className="google-sign-in-button" disabled={busy} aria-busy={busy} onClick={() => void signIn()}>{busy ? <LoaderCircle size={20} className="spin" aria-hidden="true" /> : <GoogleMark />}<span>{busy ? 'Opening Google…' : 'Continue with Google'}</span></button>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="google-account-note"><LockKeyhole size={15} aria-hidden="true" /><span>Your drawings and scripts are private to your account.</span></div>
      <p className="account-local-note">New here? Your profile is created on your first sign-in.</p>
    </section></div>
  </Root>;
}
