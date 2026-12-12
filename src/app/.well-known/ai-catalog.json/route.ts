import { aiDiscoveryCatalog } from '@/lib/mcp-discovery';

const body = JSON.stringify(aiDiscoveryCatalog);
const headers = {
  'Content-Type': 'application/ai-catalog+json',
  'Cache-Control': 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800',
  'Content-Length': String(Buffer.byteLength(body)),
  'X-Content-Type-Options': 'nosniff',
  'Access-Control-Allow-Origin': '*',
};

export function GET() { return new Response(body, { headers }); }
export function HEAD() { return new Response(null, { headers }); }
export function OPTIONS() { return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS' } }); }
