import { createHash } from 'node:crypto';
import { aiDiscoveryCatalog, mcpServerCard } from '@/lib/mcp-discovery';

function manifestResponse(request: Request, contentType: string) {
  const body = JSON.stringify(aiDiscoveryCatalog);
  const etag = '"' + createHash('sha256').update(body).digest('hex') + '"';
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=3600', 'ETag': etag,
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, If-None-Match', 'Access-Control-Expose-Headers': 'ETag',
  };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const matches = request.headers.get('if-none-match')?.split(',').map(value => value.trim().replace(/^W\//, ''));
  if (matches?.includes(etag) || matches?.includes('*')) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : body, { headers });
}

export function discoveryResponse(request: Request, catalog = false) {
  if (catalog) return manifestResponse(request, 'application/ai-catalog+json');
  const body = JSON.stringify(catalog ? aiDiscoveryCatalog : mcpServerCard);
  const etag = '"' + createHash('sha256').update(body).digest('hex') + '"';
  const headers = {
    'Content-Type': catalog ? 'application/ai-catalog+json' : 'application/mcp-server-card+json',
    'Cache-Control': 'public, max-age=3600', 'ETag': etag,
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, If-None-Match', 'Access-Control-Expose-Headers': 'ETag',
  };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const matches = request.headers.get('if-none-match')?.split(',').map(value => value.trim().replace(/^W\//, ''));
  if (matches?.includes(etag) || matches?.includes('*')) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : body, { headers });
}

export function ardResponse(request: Request) {
  return manifestResponse(request, 'application/json; charset=utf-8');
}
export function serverCardResponse(request: Request) { return discoveryResponse(request); }
