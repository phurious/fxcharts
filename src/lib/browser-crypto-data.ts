import { parseMarketKey, type MarketRef } from './markets';
import { aggregateCandles, intervalMinutes, sourceInterval, timeframeCode } from './timeframes';
import type { Candle, Interval, Quote } from './types';
import type { HistoryPage } from './history';
import type { MarketSnapshot } from './market-stream';
import { instrument } from './instruments';

export type BrowserCryptoProvider = 'binance' | 'binanceusdm';
export const BINANCE_TIMEFRAMES = Object.fromEntries(['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'].map(frame => [frame, true]));
const urls = {
  binance: { rest: 'https://data-api.binance.vision/api/v3', stream: 'wss://data-stream.binance.vision/ws', maxBars: 1000 },
  binanceusdm: { rest: 'https://fapi.binance.com/fapi/v1', stream: 'wss://fstream.binance.com/ws', maxBars: 1500 },
};
const cooldown = new Map<string, number>();

export function browserCryptoMarket(symbol: string): { market: MarketRef; provider: BrowserCryptoProvider; ticker: string } | null {
  const market = parseMarketKey(symbol);
  if (!market || !['binance','binanceusdm'].includes(market.provider) || !/^[A-Z0-9]+$/.test(market.base + market.quote)) return null;
  if (market.provider === 'binance' && market.type !== 'spot' || market.provider === 'binanceusdm' && (market.type !== 'swap' || market.settle !== market.quote)) return null;
  return { market, provider: market.provider as BrowserCryptoProvider, ticker: market.base + market.quote };
}
export const browserCryptoEnabled = () => typeof window !== 'undefined' && !!window.location;
export const browserCryptoStreamUrl = (provider: BrowserCryptoProvider) => urls[provider].stream;

async function publicJson(provider: BrowserCryptoProvider, path: string, query: URLSearchParams, signal?: AbortSignal, fresh = false): Promise<unknown> {
  if ((cooldown.get(provider) ?? 0) > Date.now()) throw new Error('Direct exchange data is temporarily unavailable.');
  const timeout = AbortSignal.timeout(7000);
  try {
    // Never use the application request helper: it attaches account/CSRF headers.
    const response = await fetch(urls[provider].rest + path + '?' + query, {
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: fresh ? 'reload' : 'default',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error('Exchange data request failed (' + response.status + ').');
    return await response.json();
  } catch (error) {
    if (!signal?.aborted) cooldown.set(provider, Date.now() + 30000);
    throw error;
  }
}

export function decodeBrowserCandles(value: unknown): Candle[] {
  if (!Array.isArray(value)) throw new Error('Invalid exchange candle response.');
  const result = new Map<number, Candle>();
  for (const row of value) {
    if (!Array.isArray(row) || row.length < 6) throw new Error('Invalid exchange candle.');
    const candle = { time: Number(row[0]) / 1000, open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) };
    if (!Object.values(candle).every(Number.isFinite) || candle.time <= 0 || Math.min(candle.open,candle.close,candle.low) <= 0 || candle.volume < 0 || candle.high < Math.max(candle.open,candle.close) || candle.low > Math.min(candle.open,candle.close)) throw new Error('Invalid exchange candle values.');
    result.set(candle.time, candle);
  }
  return [...result.values()].sort((a,b) => a.time - b.time);
}

export function decodeBrowserQuote(symbol: string, value: unknown): Quote {
  const selected = browserCryptoMarket(symbol), row = value as Record<string, unknown> | null;
  if (!selected || !row || row.symbol !== selected.ticker) throw new Error('Unexpected exchange ticker.');
  const quote: Quote = { symbol, price: Number(row.lastPrice), open: Number(row.openPrice), high: Number(row.highPrice), low: Number(row.lowPrice), volume: Number(row.volume), change: Number(row.priceChangePercent), changeAvailable: true, rangeAvailable: true, volumeAvailable: true };
  if (![quote.price,quote.open,quote.high,quote.low,quote.volume,quote.change].every(Number.isFinite) || Math.min(quote.price,quote.open,quote.low) <= 0 || quote.high < quote.low || quote.volume < 0) throw new Error('Invalid exchange quote values.');
  const bid = Number(row.bidPrice), ask = Number(row.askPrice);
  if (Number.isFinite(bid) && bid > 0) quote.bid = bid;
  if (Number.isFinite(ask) && ask > 0) quote.ask = ask;
  return quote;
}

export async function browserCryptoCandles(symbol: string, interval: Interval, before?: number, signal?: AbortSignal, fresh = false): Promise<Candle[]> {
  const selected = browserCryptoMarket(symbol);
  if (!selected) throw new Error('Direct exchange candles are unavailable for this market.');
  const base = sourceInterval(BINANCE_TIMEFRAMES, interval);
  if (!base) throw new Error('Unsupported direct exchange interval.');
  const targetRows = Math.min(2000, Math.ceil(500 * intervalMinutes(interval) / intervalMinutes(base)) + (base === interval ? 0 : 2));
  let remaining = targetRows, cursor = before === undefined ? undefined : Math.floor(before * 1000) - 1;
  const rows: Candle[] = [];
  while (remaining > 0) {
    const limit = Math.min(remaining, urls[selected.provider].maxBars);
    const query = new URLSearchParams({ symbol: selected.ticker, interval: timeframeCode(base), limit: String(limit) });
    if (cursor !== undefined) query.set('endTime', String(cursor));
    const batch = decodeBrowserCandles(await publicJson(selected.provider, '/klines', query, signal, fresh));
    if (!batch.length) break;
    if (cursor !== undefined && batch.some(bar => bar.time * 1000 > cursor!)) throw new Error('Exchange returned candles beyond the requested cursor.');
    rows.unshift(...batch); remaining -= batch.length;
    const next = batch[0].time * 1000 - 1;
    if (cursor !== undefined && next >= cursor) throw new Error('Exchange history did not advance.');
    cursor = next;
    if (batch.length < limit) break;
  }
  return aggregateCandles([...new Map(rows.map(bar => [bar.time,bar])).values()], interval, base).filter(bar => before === undefined || bar.time < before).slice(-500);
}

export async function browserCryptoSnapshot(symbol: string, interval: Interval, fresh = false): Promise<MarketSnapshot> {
  const selected = browserCryptoMarket(symbol);
  if (!selected) throw new Error('Unsupported direct exchange market.');
  const candles = await browserCryptoCandles(symbol, interval, undefined, undefined, fresh);
  if (!candles.length) throw new Error('No exchange candles are available.');
  const base = sourceInterval(BINANCE_TIMEFRAMES, interval)!;
  return { candles, quotes: [], market: instrument(symbol).market ?? selected.market, provider: selected.provider === 'binance' ? 'Binance' : 'Binance USD-M', mode: 'live', candleSource: 'exchange', historyStorage: 'disabled', fetchedAt: Date.now(), ...(base !== interval ? { aggregation: { sourceInterval: base, interval } } : {}) };
}

export async function browserCryptoHistory(symbol: string, interval: Interval, before: number, signal?: AbortSignal): Promise<HistoryPage> {
  const candles = await browserCryptoCandles(symbol, interval, before, signal);
  return { candles, nextBefore: candles[0]?.time ?? before - 500 * intervalMinutes(interval) * 60, source: 'exchange' };
}

export async function browserCryptoQuotes(symbols: string[], signal?: AbortSignal, fresh = false): Promise<{ quotes: Quote[]; remaining: string[] }> {
  const quotes: Quote[] = [], remaining = symbols.filter(symbol => !browserCryptoMarket(symbol));
  for (const provider of ['binance','binanceusdm'] as const) {
    const selected = symbols.filter(symbol => browserCryptoMarket(symbol)?.provider === provider);
    if (!selected.length) continue;
    try {
      if (provider === 'binance') {
        const query = new URLSearchParams({ symbols: JSON.stringify(selected.map(symbol => browserCryptoMarket(symbol)!.ticker)) });
        const rows = await publicJson(provider, '/ticker/24hr', query, signal, fresh);
        if (!Array.isArray(rows)) throw new Error('Invalid exchange quote response.');
        for (const symbol of selected) quotes.push(decodeBrowserQuote(symbol, rows.find(row => row.symbol === browserCryptoMarket(symbol)!.ticker)));
      } else {
        // Futures has no symbols batch parameter. Bound parallel requests.
        for (let i = 0; i < selected.length; i += 4) {
          const batch = await Promise.all(selected.slice(i,i+4).map(async symbol => decodeBrowserQuote(symbol, await publicJson(provider, '/ticker/24hr', new URLSearchParams({ symbol: browserCryptoMarket(symbol)!.ticker }), signal, fresh))));
          quotes.push(...batch);
        }
      }
    } catch {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      remaining.push(...selected.filter(symbol => !quotes.some(quote => quote.symbol === symbol)));
    }
  }
  return { quotes, remaining };
}
