import { getSession as localSession,requireSession as localRequired,sessionToken } from './auth';
import { cloudSession,validateCloudSession } from './supabase-auth';
import { supabaseAuthEnabled } from './supabase';
import { HttpError } from './http';
import type { Session } from './auth';
import type { CloudSession } from './supabase-auth';
// Temporary local cutover support. Vercel never opens a legacy SQLite database.
export function legacySessionAllowed(request: Request) { return process.env.FIRSTCHARTVIEW_ALLOW_LEGACY_SESSIONS === 'true' && !process.env.VERCEL && !!sessionToken(request); }
export async function getSession(request:Request): Promise<Session | CloudSession | null> {
  if (!supabaseAuthEnabled()) return localSession(request);
  const cloud = await cloudSession(request);
  return cloud ?? (legacySessionAllowed(request) ? localSession(request) : null);
}
export async function requireSession(request:Request,write=false): Promise<Session | CloudSession> {
  if (!supabaseAuthEnabled()) return localRequired(request,write);
  const session = await getSession(request);
  if (session && 'client' in session) return validateCloudSession(request,session,write);
  if (session) return localRequired(request,write);
  throw new HttpError('Sign in to access your workspace',401);
}
