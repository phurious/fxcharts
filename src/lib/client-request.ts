'use client';
import { dataRequestCache } from './data-cache';

let clientAuth: { userId: string; csrfToken: string } | null = null;
let workspaceVersion = 0;
export function setClientAuth(value: typeof clientAuth) { if (value?.userId !== clientAuth?.userId) workspaceVersion = 0; clientAuth = value; }
export function clientAccountKey() { return clientAuth?.userId ?? 'guest'; }
export class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function requestJson<T = any>(url: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  const identity = clientAuth;
  if (identity && ['/api/workspace','/api/alerts','/api/layouts','/api/market','/api/symbols','/api/profile','/api/drawings','/api/history','/api/auth/password','/api/auth/logout'].some(prefix=>url.startsWith(prefix))) {
    headers.set('X-Account-ID', identity.userId);
    if (!['GET', 'HEAD'].includes(options?.method ?? 'GET')) headers.set('X-CSRF-Token', identity.csrfToken);
    if (!['GET','HEAD'].includes(options?.method ?? 'GET') && ['/api/workspace','/api/layouts','/api/drawings'].some(prefix=>url.startsWith(prefix)) && !headers.has('If-Match')) headers.set('If-Match',String(workspaceVersion));
  }
  const response = await fetch(url, { ...options, headers, credentials: 'same-origin', cache: dataRequestCache(url, options) });
  const body = await response.json();
  if(identity&&identity.userId!==clientAuth?.userId&&['/api/workspace','/api/layouts','/api/alerts','/api/market','/api/symbols','/api/profile','/api/drawings'].some(prefix=>url.startsWith(prefix)))throw new RequestError('Account changed. Refresh your session.',401);
  if (!response.ok) {
    if (response.status === 401 && identity && identity === clientAuth && !url.startsWith('/api/auth/')) window.dispatchEvent(new Event('firstchartview-session-expired'));
    throw new RequestError(body.error ?? 'Request failed', response.status);
  }
  if (identity && identity.userId === clientAuth?.userId && Number.isSafeInteger(body.version)) workspaceVersion = Math.max(workspaceVersion,body.version);
  return body as T;
}
