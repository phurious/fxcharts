import { authClient } from './supabase-auth';
import { supabaseAuthEnabled } from './supabase';
import { HttpError, requestOrigin } from './http';
import { authReturnPath } from '../lib/google-auth';
import { cookies } from 'next/headers';

export async function startGoogleSignIn(request: Request, next: unknown) {
  if (!supabaseAuthEnabled()) throw new HttpError('Google sign-in is unavailable. Please try again later.', 503);
  const origin = requestOrigin(request), client = await authClient();
  const callback = new URL('/api/auth/callback', origin);
  (await cookies()).set('firstchartview_oauth_next', authReturnPath(next), { httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax', path: '/api/auth', maxAge: 600 });
  const { data, error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: callback.toString(), skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } } });
  if (error || !data.url) throw new HttpError('Google sign-in is unavailable. Please try again.', 503);
  // The server SDK creates the PKCE verifier cookie. Only the configured
  // Supabase authorization endpoint is accepted as the browser redirect.
  const url = new URL(data.url), configured = new URL(process.env.SUPABASE_URL!);
  if (url.origin !== configured.origin || url.pathname !== '/auth/v1/authorize' || url.searchParams.get('provider') !== 'google') throw new HttpError('Google sign-in is unavailable. Please try again.', 503);
  return { url: url.toString() };
}
