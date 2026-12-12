import { NextResponse, type NextRequest } from 'next/server';
import { markdownResponse, prefersMarkdown } from './lib/agent-markdown';
import { LEGACY_CHART_KEYS } from './lib/site';

export function proxy(request: NextRequest) {
  const isDocument = (request.method === 'GET' || request.method === 'HEAD') &&
    !request.headers.has('rsc') && !request.headers.has('next-router-state-tree') &&
    !request.nextUrl.searchParams.has('_rsc');
  // Do not convert account/editor deep links into a public metadata export.
  const isPublicRoot = !LEGACY_CHART_KEYS.some(key => request.nextUrl.searchParams.has(key));
  if (isDocument && isPublicRoot && prefersMarkdown(request.headers.get('accept'))) {
    return markdownResponse(request.method === 'HEAD', true);
  }
  const response = NextResponse.next();
  response.headers.set('Vary', 'Accept');
  return response;
}
export const config = { matcher: '/' };
