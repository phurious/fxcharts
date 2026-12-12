import { requireSession } from '@/server/app-auth';
import { saveLayout, deleteLayout, getLayout, listLayouts, expectedVersion } from '@/server/user-repository';
import { HttpError, errorResponse, limitedJson, requireJson } from '@/server/http';
import { parseSavedLayout } from '@/lib/validation';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'no-store' };
function layoutId(request: Request) {
  const id = new URL(request.url).searchParams.get('id');
  if (!id || id.length > 100) throw new HttpError('Invalid layout ID', 400);
  return id;
}
export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    if (new URL(request.url).searchParams.has('id')) {
      const layout = await getLayout(session, layoutId(request));
      if (!layout) throw new HttpError('Layout not found', 404);
      return Response.json({ layout }, { headers: noStore });
    }
    return Response.json({ layouts: await listLayouts(session) }, { headers: noStore });
  } catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try { const session = await requireSession(request, true); requireJson(request); return Response.json(await saveLayout(session, null, parseSavedLayout(await limitedJson(request, 1500000)), expectedVersion(request)), { status: 201, headers: noStore }); }
  catch (error) { return errorResponse(error); }
}
export async function PUT(request: Request) {
  try { const session = await requireSession(request, true); requireJson(request); return Response.json(await saveLayout(session, layoutId(request), parseSavedLayout(await limitedJson(request, 1500000)), expectedVersion(request)), { headers: noStore }); }
  catch (error) { return errorResponse(error); }
}
export async function DELETE(request: Request) {
  try { const session = await requireSession(request, true); if (!await deleteLayout(session, layoutId(request))) throw new HttpError('Layout not found', 404); return Response.json({ ok: true }, { headers: noStore }); }
  catch (error) { return errorResponse(error); }
}
