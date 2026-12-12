import { compareExchanges, getCryptoScreener, getMarketIntel, marketObservationHistory, marketTradeHistory } from '@/server/market-intel';
import { historyMarketKey } from '@/server/history-repository';
import { parseMarketKey } from '@/lib/markets';
import { errorResponse } from '@/server/http';
import { browserDataHeaders, DATA_CACHE_SECONDS } from '@/lib/data-cache';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams, kind = params.get('kind') ?? 'intel', raw = params.get('symbol') ?? '';
    if (kind === 'screener') return Response.json({ rows: await getCryptoScreener(), updatedAt: Date.now() }, { headers: browserDataHeaders(DATA_CACHE_SECONDS.intel) });
    const symbol = parseMarketKey(raw) ? raw : historyMarketKey(raw);
    if (!parseMarketKey(symbol)) throw new Error('Choose a supported crypto market.');
    if (kind === 'compare') return Response.json({ rows: await compareExchanges(symbol), updatedAt: Date.now() }, { headers: browserDataHeaders(DATA_CACHE_SECONDS.intel) });
    if (kind === 'history') { const before = Number(params.get('before')) || undefined; return Response.json({ observations: await marketObservationHistory(symbol, before), trades: await marketTradeHistory(symbol, before) }, { headers: browserDataHeaders(DATA_CACHE_SECONDS.intel) }); }
    if (kind === 'intel') return Response.json(await getMarketIntel(symbol), { headers: browserDataHeaders(DATA_CACHE_SECONDS.intel) });
    throw new Error('Unknown market intelligence request.');
  } catch (error) { return errorResponse(error, 502); }
}
