import { searchExchangeMarkets } from '@/server/exchange-data';
import { errorResponse } from '@/server/http';
import { browserDataHeaders, DATA_CACHE_SECONDS } from '@/lib/data-cache';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams, query = params.get('q') ?? '', provider = params.get('provider') ?? 'all', type = params.get('type') ?? 'all';
    if (query.length > 80 || !['all', 'spot', 'swap', 'future','option','rwa'].includes(type)) throw new Error('Invalid symbol search.');
    const complete = params.get('catalog') === '1';
    if (complete && provider === 'all') throw new Error('Choose one provider for a full catalogue.');
    const retry = params.get('retry') === '1';
    const result = searchExchangeMarkets(query, provider, type, retry, complete);
    return Response.json(result, { headers: browserDataHeaders(retry || result.loading || result.errors.length ? 0 : provider==='delta'||provider==='delta-india'?30:DATA_CACHE_SECONDS.symbols) });
  } catch (error) { return errorResponse(error); }
}
