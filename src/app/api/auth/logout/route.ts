import { revokeSession, sessionCookie } from '@/server/auth';
import { requireSession, legacySessionAllowed } from '@/server/app-auth';
import { errorResponse } from '@/server/http';
import { cloudLogout } from '@/server/supabase-auth';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    const session = await requireSession(request, true);
    if ('client' in session) { await cloudLogout(request); if (legacySessionAllowed(request)) revokeSession(request); }
    else revokeSession(request);
    return Response.json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie(request, '', true), 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
