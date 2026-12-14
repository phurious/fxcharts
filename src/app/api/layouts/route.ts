import { getSession, requireSession } from '@/server/app-auth';
import { supabaseAuthEnabled } from '@/server/supabase';
import * as localLayouts from '@/server/layouts';
import { saveLayout, deleteLayout, getLayout, listLayouts, expectedVersion } from '@/server/user-repository';
import { HttpError, errorResponse, limitedJson, requireJson, requireSameOrigin } from '@/server/http';
import { parseLayoutSnapshot } from '@/lib/layout-storage';
import { parseSavedLayout } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'no-store' };

function layoutId(request: Request) {
  const id = new URL(request.url).searchParams.get('id');
  if (!id || id.length > 100) throw new HttpError('Invalid layout ID', 400);
  return id;
}

function parseBody(raw: unknown) {
  const parsed = parseSavedLayout(raw);
  const snapshot = raw && typeof raw === 'object' && 'snapshot' in raw && (raw as { snapshot?: unknown }).snapshot !== undefined
    ? parseLayoutSnapshot((raw as { snapshot?: unknown }).snapshot)
    : undefined;
  return { ...parsed, ...(snapshot ? { snapshot } : {}) };
}

export async function GET(request: Request) {
  try {
    const session = await getSession(request);
    const hasId = new URL(request.url).searchParams.has('id');
    if (session) {
      if (hasId) {
        const layout = await getLayout(session, layoutId(request));
        if (!layout) throw new HttpError('Layout not found', 404);
        return Response.json({ layout }, { headers: noStore });
      }
      return Response.json({ layouts: await listLayouts(session) }, { headers: noStore });
    }
    if (supabaseAuthEnabled()) throw new HttpError('Sign in to access your workspace', 401);
    const userId = localLayouts.ensureLocalLayoutUser();
    if (hasId) {
      const layout = localLayouts.getLayout(userId, layoutId(request));
      if (!layout) throw new HttpError('Layout not found', 404);
      return Response.json({ layout }, { headers: noStore });
    }
    return Response.json({ layouts: localLayouts.listLayouts(userId) }, { headers: noStore });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    requireJson(request);
    const payload = parseBody(await limitedJson(request, 2500000));
    const existingSession = await getSession(request);
    if (existingSession || supabaseAuthEnabled()) {
      const session = await requireSession(request, true);
      return Response.json(await saveLayout(session, null, payload, expectedVersion(request)), { status: 201, headers: noStore });
    }
    requireSameOrigin(request);
    const userId = localLayouts.ensureLocalLayoutUser();
    return Response.json({ layout: localLayouts.createLayout(userId, payload) }, { status: 201, headers: noStore });
  } catch (error) { return errorResponse(error); }
}

export async function PUT(request: Request) {
  try {
    requireJson(request);
    const id = layoutId(request);
    const payload = parseBody(await limitedJson(request, 2500000));
    const existingSession = await getSession(request);
    if (existingSession || supabaseAuthEnabled()) {
      const session = await requireSession(request, true);
      return Response.json(await saveLayout(session, id, payload, expectedVersion(request)), { headers: noStore });
    }
    requireSameOrigin(request);
    const userId = localLayouts.ensureLocalLayoutUser();
    return Response.json({ layout: localLayouts.updateLayout(userId, id, payload) }, { headers: noStore });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const id = layoutId(request);
    const existingSession = await getSession(request);
    if (existingSession || supabaseAuthEnabled()) {
      const session = await requireSession(request, true);
      if (!await deleteLayout(session, id)) throw new HttpError('Layout not found', 404);
      return Response.json({ ok: true }, { headers: noStore });
    }
    requireSameOrigin(request);
    const userId = localLayouts.ensureLocalLayoutUser();
    if (!localLayouts.deleteLayout(userId, id)) throw new HttpError('Layout not found', 404);
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) { return errorResponse(error); }
}
