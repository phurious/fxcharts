import { getWorkspace, saveWorkspace, expectedVersion } from '@/server/user-repository';
import { parseWorkspace } from '@/lib/validation';
import { errorResponse, limitedJson, requireJson } from '@/server/http';
import { requireSession } from '@/server/app-auth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try { return Response.json(await getWorkspace(await requireSession(request)), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (error) { return errorResponse(error); }
}
export async function PUT(request: Request) {
  try {
    const session = await requireSession(request, true); requireJson(request);
    const workspace = parseWorkspace(await limitedJson(request, 1500000));
    return Response.json(await saveWorkspace(session, workspace, expectedVersion(request)), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
