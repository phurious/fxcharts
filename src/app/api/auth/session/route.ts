import { getSession } from '@/server/app-auth';
import { supabaseAuthEnabled } from '@/server/supabase';
import { errorResponse } from '@/server/http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    const session = await getSession(request);
    return Response.json({ ...(session ? { user: session.user, csrfToken: session.csrfToken } : { user: null }), backend: supabaseAuthEnabled() ? 'supabase' : 'sqlite' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
