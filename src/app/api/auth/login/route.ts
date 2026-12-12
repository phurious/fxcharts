import { loginAccount, createSession, revokeSession, sessionCookie, consumeLimit } from '@/server/auth';
import { errorResponse, limitedJson, requireJson, requireSameOrigin } from '@/server/http';
import { supabaseAuthEnabled } from '@/server/supabase';
import { cloudLogin } from '@/server/supabase-auth';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    requireSameOrigin(request); requireJson(request);
    if (supabaseAuthEnabled()) return Response.json(await cloudLogin(request, await limitedJson(request)), { headers: { 'Cache-Control': 'no-store' } });
    consumeLimit('login:local', 120, 15 * 60000);
    const user = await loginAccount(await limitedJson(request));
    revokeSession(request);
    const session = createSession(user);
    return Response.json({ user, csrfToken: session.csrfToken }, { headers: { 'Set-Cookie': sessionCookie(request, session.token), 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
