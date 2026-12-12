import { startGoogleSignIn } from '@/server/google-auth';
import { errorResponse, limitedJson, requireJson, requireSameOrigin } from '@/server/http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  try {
    requireSameOrigin(request); requireJson(request);
    const value = await limitedJson(request, 4096);
    const next = value && typeof value === 'object' && 'next' in value ? value.next : undefined;
    return Response.json(await startGoogleSignIn(request, next), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
