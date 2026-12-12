import { authClient, cloudSession } from '@/server/supabase-auth';
import { supabaseAuthEnabled } from '@/server/supabase';
import { requestOrigin } from '@/server/http';
import { cookies } from 'next/headers';
import { authReturnPath } from '@/lib/google-auth';
import { NextResponse } from 'next/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const url = new URL(request.url), origin = requestOrigin(request);
  const store = await cookies();
  const destination = new URL(authReturnPath(url.searchParams.get('next') ?? store.get('firstchartview_oauth_next')?.value), origin);
  store.delete('firstchartview_oauth_next');
  try {
    const code = url.searchParams.get('code');
    if (supabaseAuthEnabled() && code && !url.searchParams.has('error')) {
      const client = await authClient();
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (!error) {
        (await cookies()).delete('firstchartview_supabase_csrf');
        if (await cloudSession(request)) return NextResponse.redirect(destination, { status: 303, headers: { 'Cache-Control': 'no-store' } });
      }
    }
  } catch { /* Never reflect provider messages, tokens or failed exchange details. */ }
  destination.searchParams.set('auth_error', url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'verification_failed');
  return NextResponse.redirect(destination, { status: 303, headers: { 'Cache-Control': 'no-store' } });
}
