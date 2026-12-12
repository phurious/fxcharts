import { registerAccount, createSession, revokeSession, sessionCookie, consumeLimit } from '@/server/auth';
import { errorResponse, limitedJson, requireJson, requireSameOrigin } from '@/server/http';
import { supabaseAuthEnabled } from '@/server/supabase';
import { cloudRegister } from '@/server/supabase-auth';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    requireSameOrigin(request); requireJson(request);
    if (supabaseAuthEnabled()) return Response.json(await cloudRegister(request, await limitedJson(request)), { status: 201, headers: { 'Cache-Control': 'no-store' } });
    consumeLimit('register:local', 60, 60 * 60000);
    const user = await registerAccount(await limitedJson(request));
    revokeSession(request);
    const session = createSession(user);
    return Response.json({ user, csrfToken: session.csrfToken }, { status: 201, headers: { 'Set-Cookie': sessionCookie(request, session.token), 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
