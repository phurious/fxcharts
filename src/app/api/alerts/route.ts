import { createAlert, deleteAlert, listAlerts, listEvents, markEventsRead } from '@/server/user-repository';
import { workerStatus } from '@/server/alert-repository';
import { parseAlert } from '@/lib/validation';
import { errorResponse, HttpError, limitedJson, requireJson } from '@/server/http';
import { requireSession } from '@/server/app-auth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    return Response.json({ alerts: await listAlerts(session), events: await listEvents(session), worker: await workerStatus() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try {
    const session = await requireSession(request, true); requireJson(request);
    const value = parseAlert(await limitedJson(request));
    return Response.json({ alert: await createAlert(session, value) }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}
export async function DELETE(request: Request) {
  try {
    const session = await requireSession(request, true);
    const id = new URL(request.url).searchParams.get('id');
    if (!id || id.length > 100) throw new Error('Invalid alert ID');
    if (!await deleteAlert(session, id)) throw new HttpError('Alert not found', 404);
    return Response.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
export async function PATCH(request: Request) {
  try { const session = await requireSession(request, true); await markEventsRead(session); return Response.json({ ok: true }); }
  catch (error) { return errorResponse(error); }
}
