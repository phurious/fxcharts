import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './http';
import { requiresCloudStorage } from './community-storage';
let admin: SupabaseClient | undefined;
export const supabaseAuthEnabled = () => requiresCloudStorage() || process.env.FIRSTCHARTVIEW_AUTH_BACKEND === 'supabase';
export const supabaseHistoryEnabled = () => false; // Market history is source-only, regardless of legacy environment settings.
export function supabaseAdmin() {
  const url=process.env.SUPABASE_URL, key=process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new HttpError('Supabase server configuration is missing.', 503);
  return admin ??= createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:init?.signal??AbortSignal.timeout(30000)})}});
}
export function databaseError(error: {code?:string;message:string} | null) {
  if (!error) return;
  if (error.code==='40001') throw new HttpError('Workspace changed on another device. Reload before saving.',409);
  if (error.code==='23505') throw new HttpError('This record already exists.',409);
  if (error.code==='42501') throw new HttpError('Access denied.',403);
  throw new HttpError('Database request failed. Please retry.',503);
}
