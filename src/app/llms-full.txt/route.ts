import { fullDocumentation } from '@/lib/ai-catalog';

export const dynamic = 'force-static';
export const revalidate = 86_400;

function response(includeBody = true) {
  const body = fullDocumentation();
  return new Response(includeBody ? body : null, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800',
      'Content-Length': String(Buffer.byteLength(body)),
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function GET() { return response(); }
export function HEAD() { return response(false); }
