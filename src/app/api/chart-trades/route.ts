import { parseMarketKey } from '@/lib/markets';
import { browserDataHeaders, DATA_CACHE_SECONDS } from '@/lib/data-cache';
import type { PublicTrade } from '@/lib/types';
import { errorResponse } from '@/server/http';
import { backtestTicksRange } from '@/server/backtest';
import { marketTradeHistory } from '@/server/market-intel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Tick history windows for the tick tape chart and footprint/profiles.
// Exchange markets serve recorded trades; the backtest provider serves its
// recorded tick parquet store. Times are epoch milliseconds on the wire.
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams,
      symbol = params.get('symbol') ?? '',
      from = Number(params.get('from')),
      before = Number(params.get('before'));
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(before) || before <= from) throw new Error('Invalid trade window.');
    if (before - from > 31 * 86400000) throw new Error('Trade window is limited to 31 days.');
    let trades: PublicTrade[];
    if (parseMarketKey(symbol)?.provider === 'backtest') {
      const ticks = await backtestTicksRange(from / 1000, before / 1000);
      trades = ticks.map((tick, index) => ({ id: `${tick.time}-${index}`, time: tick.time * 1000, price: tick.price, amount: 0 }));
    } else if (parseMarketKey(symbol)) {
      trades = await marketTradeHistory(symbol, before, 10000, from);
    } else {
      throw new Error('Tick history is available for live exchange markets and the backtest archive.');
    }
    return Response.json({
      trades,
      recordedFrom: trades[0]?.time ?? null,
      recordedTo: trades.at(-1)?.time ?? null,
      limited: trades.length >= 100000,
      partial: trades.length > 0 && (trades[0].time > from || trades.at(-1)!.time < before - 1000),
    }, { headers: browserDataHeaders(DATA_CACHE_SECONDS.trades) });
  } catch (error) { return errorResponse(error, 502); }
}
