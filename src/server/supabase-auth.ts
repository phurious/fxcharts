import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { randomBytes,timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Session } from './auth';
import { requestOrigin,requireSameOrigin,HttpError } from './http';
import { supabaseAdmin,databaseError } from './supabase';
import { googleProfileName } from '../lib/google-auth';
const CSRF_COOKIE='firstchartview_supabase_csrf';
export type CloudSession=Session&{client:SupabaseClient};
export async function authClient() {
  const store=await cookies(),url=process.env.SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if(!url||!key)throw new Error('Supabase Auth is not configured.');
  return createServerClient(url,key,{cookieOptions:{httpOnly:true,sameSite:'lax',path:'/',secure:process.env.FIRSTCHARTVIEW_ORIGIN?.startsWith('https:')??false},cookies:{getAll:()=>store.getAll(),setAll:values=>{for(const {name,value,options}of values)store.set(name,value,options);}}});
}
async function csrf(request:Request,rotate=false) {
  const store=await cookies();let token=store.get(CSRF_COOKIE)?.value;
  if(rotate||!token||!/^[a-zA-Z0-9_-]{43}$/.test(token)){token=randomBytes(32).toString('base64url');store.set(CSRF_COOKIE,token,{httpOnly:true,sameSite:'strict',secure:requestOrigin(request).startsWith('https:'),path:'/',maxAge:7*86400});}
  return token;
}
export async function cloudSession(request:Request):Promise<CloudSession|null> {
  requestOrigin(request);const client=await authClient();
  const {data,error}=await client.auth.getUser();if(error){if(error.name==='AuthSessionMissingError'||[400,401,403].includes(error.status??0))return null;throw new HttpError('Account service unavailable. Please retry.',503);}if(!data.user)return null;
  const profile=await client.from('profiles').select('id,username,display_name').eq('id',data.user.id).single();databaseError(profile.error);
  if(!profile.data)throw new HttpError('Your profile is unavailable. Please retry.',503);
  const autoUsername = 'user_' + data.user.id.replaceAll('-', '').slice(0, 20);
  const googleName = data.user.app_metadata.providers?.includes('google') ? googleProfileName(data.user.user_metadata) : null;
  if (googleName && profile.data.username === autoUsername && profile.data.display_name === autoUsername) {
    const saved = await client.from('profiles').update({ display_name: googleName }).eq('id', data.user.id).eq('display_name', autoUsername).select('display_name').maybeSingle();
    databaseError(saved.error);
    if (saved.data) profile.data.display_name = saved.data.display_name;
  }
  return {user:{id:profile.data.id,username:profile.data.username,displayName:profile.data.display_name},csrfToken:await csrf(request),expiresAt:Date.now()+7*86400000,client};
}
export async function validateCloudSession(request:Request,session:CloudSession|null,write=false) {
  if(!session)throw new HttpError('Sign in to access your workspace',401);
  const account=request.headers.get('x-account-id');if(account&&account!==session.user.id)throw new HttpError('Account changed. Refresh your session.',401);
  if(write){requireSameOrigin(request);const a=Buffer.from(request.headers.get('x-csrf-token')??''),b=Buffer.from(session.csrfToken);if(a.length!==b.length||!timingSafeEqual(a,b))throw new HttpError('Invalid CSRF token. Refresh and try again.',403);}
  return session;
}
export async function requireCloudSession(request:Request,write=false) {
  return validateCloudSession(request,await cloudSession(request),write);
}
function credentials(input:unknown,registering:boolean) {
  if(!input||typeof input!=='object')throw new HttpError('Enter your account details',400);
  const value=input as Record<string,unknown>,username=(typeof value.username==='string'?value.username:'').trim().toLowerCase(),email=(typeof value.email==='string'?value.email:username.includes('@')?username:'').trim().toLowerCase(),password=typeof value.password==='string'?value.password:'',displayName=(typeof value.displayName==='string'?value.displayName:username).trim();
  if(password.length<(registering?12:1)||password.length>128)throw new HttpError(registering?'Password must be 12–128 characters':'Invalid username or password',registering?400:401);
  if(registering&&(!/^[a-z0-9_]{3,32}$/.test(username)||!displayName||displayName.length>60||email.length>254||email.split('').some(c=>c.charCodeAt(0)<=32)||!/^[^@]+@[^@]+[.][^@]+$/.test(email)))throw new HttpError('Enter a username, display name and valid email address',400);
  return {username,email,password,displayName};
}
export async function cloudRegister(request:Request,input:unknown) {
  const value=credentials(input,true),client=await authClient();
  const {data,error}=await client.auth.signUp({email:value.email,password:value.password,options:{data:{username:value.username,display_name:value.displayName},emailRedirectTo:requestOrigin(request)+'/api/auth/callback'}});
  if(error)throw new HttpError('Could not create account. Check your details or use password recovery.',400);
  if(!data.session)return {pending:true,message:'Check your email to confirm your account, then sign in.'};
  await csrf(request,true);const session=await cloudSession(request);if(!session)throw new HttpError('Account verification is required before signing in.',401);
  return {user:session.user,csrfToken:session.csrfToken};
}
export async function cloudLogin(request:Request,input:unknown) {
  const value=credentials(input,false);let email=value.email;
  if(!email){const profile=await supabaseAdmin().from('profiles').select('id').eq('username',value.username).maybeSingle();databaseError(profile.error);if(profile.data){const account=await supabaseAdmin().auth.admin.getUserById(profile.data.id);email=account.data.user?.email??'';}}
  if(!email)throw new HttpError('Invalid username/email or password.',401);
  const client=await authClient(),result=await client.auth.signInWithPassword({email,password:value.password});if(result.error)throw new HttpError('Invalid username/email or password.',401);
  await csrf(request,true);const session=await cloudSession(request);if(!session)throw new HttpError('Sign in failed',401);
  return {user:session.user,csrfToken:session.csrfToken};
}
export async function cloudLogout(request:Request){const session=await requireCloudSession(request,true);await session.client.auth.signOut();(await cookies()).delete(CSRF_COOKIE);}
