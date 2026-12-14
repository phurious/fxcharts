import { getCandles, getQuotes } from '@/server/market';
import { getExchangeSnapshot } from '@/server/exchange-data';
import { isInterval, sourceInterval } from '@/lib/timeframes';
import { DEFAULT_WORKSPACE, instrument, isSupportedSymbol } from '@/lib/instruments';
import { parseMarketKey, PROVIDERS } from '@/lib/markets';
import { historyMarketKey } from '@/lib/history-market';
import { errorResponse } from '@/server/http';
import { browserDataHeaders, DATA_CACHE_SECONDS } from '@/lib/data-cache';
import type { Interval } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const mode = query.get('mode') ?? 'live';
  const interval = query.get('interval') ?? DEFAULT_WORKSPACE.interval;
  const symbol = query.get('symbol') ?? DEFAULT_WORKSPACE.symbol;
  const watched = (query.get('symbols') ?? '').split(',').filter(Boolean);
  const candlesOnly = query.get('candlesOnly') === '1', quotesOnly = query.get('quotesOnly') === '1';
  try {
    if (mode !== 'live' || !isInterval(interval)) throw new Error('Choose a live crypto market and supported timeframe.');
    instrument(symbol);
    if (candlesOnly && quotesOnly) throw new Error('Choose a candle or quote request, not both.');
    if (watched.length > (quotesOnly ? 64 : 32) || watched.some(value => !isSupportedSymbol(value))) throw new Error('Invalid watchlist selection.');
    if (quotesOnly) {
      const hasOanda = watched.some(value => parseMarketKey(value)?.provider === 'oanda');
      return Response.json(
        { quotes: await getQuotes('live', undefined, watched), mode: 'live', fetchedAt: Date.now() },
        { headers: browserDataHeaders(hasOanda ? 0 : DATA_CACHE_SECONDS.market) },
      );
    }

    const providerId = parseMarketKey(symbol)?.provider;
    const adapterMarket = providerId === 'oanda' || providerId === 'backtest';
    const exchangeKey = !adapterMarket && (parseMarketKey(symbol) ? symbol : !['1', '5', '15', '60', '240', '1440'].includes(interval) ? historyMarketKey(symbol) : null);
    const snapshot = exchangeKey ? await getExchangeSnapshot(exchangeKey, interval as Interval, candlesOnly ? { fast: true } : undefined) : null;
    const candles = snapshot ? snapshot.candles : await getCandles(symbol, interval as Interval, 'live');
    if (!candles.length && snapshot?.market.type !== 'option') throw new Error('No exchange candles are available for this market and timeframe.');
    const quotes = candlesOnly ? [] : await getQuotes('live', symbol, watched);
    const item = instrument(symbol);
    // Adapter markets (Oanda, backtest) skip the exchange snapshot layer, so the
    // parsed market metadata rides along for the client to register.
    const marketRef = !snapshot ? parseMarketKey(symbol) : null;
    const source = snapshot ? null : sourceInterval(Object.fromEntries((PROVIDERS.find(provider => provider.id === (item.market?.provider ?? (item.deltaSymbol ? 'delta-india' : 'kraken')))?.timeframes ?? []).map(frame => [frame, true])), interval as Interval);
    return Response.json(
      {
        candles,
        candleSource: 'exchange',
        quotes,
        mode: 'live',
        historyStorage: 'disabled',
        ...(snapshot ? { market: snapshot.market } : marketRef ? { market: marketRef } : {}),
        ...(snapshot?.aggregation ? { aggregation: snapshot.aggregation } : source && source !== interval ? { aggregation: { sourceInterval: source, interval } } : {}),
        provider: item.exchange ?? PROVIDERS.find(provider => provider.id === (item.market?.provider ?? (item.deltaSymbol ? 'delta-india' : 'kraken')))?.name ?? (item.deltaSymbol ? 'Delta Exchange India' : 'Kraken'),
        fetchedAt: Date.now(),
        ...(providerId === 'oanda' ? {} : { pollingSeconds: 15 }),
      },
      { headers: browserDataHeaders(providerId === 'oanda' ? 0 : DATA_CACHE_SECONDS.market) },
    );
  } catch (error) { return errorResponse(error, 502); }
}
