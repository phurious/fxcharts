import { DELTA_INSTRUMENTS, LIVE_INSTRUMENTS, instrument } from '../lib/instruments';
import { demoCandles, demoQuotes } from '../lib/demo';
import type { Candle, FeedMode, Interval, Quote } from '../lib/types';
import { getDeltaCandles, getDeltaQuotes } from './delta-market';
import { parseMarketKey } from '../lib/markets';
import { historyMarketKey } from './history-repository';
import { getOandaCandles, getOandaQuote } from './oanda';
import { BACKTEST_SYMBOL, backtestCandles, backtestCandlesRange, backtestInfo } from './backtest';

type CacheEntry = { expiry: number; data: unknown };
const cache = new Map<string, CacheEntry>();
const pending = new Map<string, Promise<unknown>>();
async function kraken<T>(path: string): Promise<T> {
  const cached = cache.get(path);
  if (cached && cached.expiry > Date.now()) return cached.data as T;
  if (pending.has(path)) return pending.get(path) as Promise<T>;
  const request = (async () => {
    const response = await fetch(`https://api.kraken.com/0/public/${path}`, { signal: AbortSignal.timeout(10000), cache: 'no-store', headers: { 'User-Agent': 'FirstChartView/0.1' } });
    if (!response.ok) throw new Error(`Market provider returned ${response.status}`);
    const body = await response.json() as { error: string[]; result: T };
    if (body.error?.length) throw new Error(`Market provider: ${body.error.join(', ')}`);
    if (!body.result) throw new Error('Invalid market provider response');
    cache.set(path, { data: body.result, expiry: Date.now() + 12000 });
    return body.result;
  })();
  pending.set(path, request);
  try { return await request; } finally { pending.delete(path); }
}
export async function getCandles(symbol: string, interval: Interval, mode: FeedMode): Promise<Candle[]> {
  const item = instrument(symbol);
  if (item.market?.provider === 'oanda') {
    if (mode !== 'live') throw new Error('Exchange-specific markets require live data.');
    const candles = await getOandaCandles(item.market.base + '/' + item.market.quote, interval);
    if (!candles.length) throw new Error('Oanda returned no candles for this timeframe.');
    return candles;
  }
  if (item.market?.provider === 'backtest') {
    if (mode !== 'live') throw new Error('Exchange-specific markets require live data.');
    // The archive ends at its latest recorded day, not at wall-clock now.
    const info = await backtestInfo();
    const latest = Object.values(info.tfs).flat().sort().at(-1);
    const end = latest ? Math.floor(Date.parse(latest + 'T00:00:00Z') / 1000) + 86399 : Math.floor(Date.now() / 1000);
    return backtestCandlesRange(interval, end - Math.min(2000 * 60 * 60, 30 * 86400), end);
  }
  if (item.market) { if (mode !== 'live') throw new Error('Exchange-specific markets require live data.'); const {getExchangeSnapshot}=await import('./exchange-data');return (await getExchangeSnapshot(symbol, interval)).candles; }
  if (mode === 'demo') return demoCandles(symbol, interval, symbol === 'XAUUSD' && interval === '5' || symbol === 'XAUTUSD.P' ? 800 : 500);
  if (!['1', '5', '15', '60', '240', '1440'].includes(interval)) {const {getExchangeSnapshot}=await import('./exchange-data');return (await getExchangeSnapshot(historyMarketKey(symbol), interval)).candles;}
  if (item.deltaSymbol) return getDeltaCandles(item.deltaSymbol, interval);
  if (!item.pair) throw new Error(`Live data for ${symbol} is not configured. Choose a crypto market with a live exchange feed.`);
  const result = await kraken<Record<string, unknown>>(`OHLC?pair=${item.pair}&interval=${interval}`);
  const key = Object.keys(result).find(k => k !== 'last');
  if (!key || !Array.isArray(result[key])) throw new Error('Provider returned no historical bars');
  const unique = new Map<number, Candle>();
  for (const row of result[key] as (string | number)[][]) {
    const candle = { time: Number(row[0]), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[6]) };
    if (Object.values(candle).every(Number.isFinite) && candle.close > 0 && candle.volume >= 0 && candle.high >= Math.max(candle.open, candle.close) && candle.low <= Math.min(candle.open, candle.close)) unique.set(candle.time, candle);
  }
  const candles = [...unique.values()].sort((a, b) => a.time - b.time);
  if (!candles.length) throw new Error('Provider returned no valid historical bars');
  return candles;
}
type Ticker = { c: string[]; o: string; h: string[]; l: string[]; v: string[]; b?: string[]; a?: string[] };
export function decodeKrakenQuotes(result: Record<string, Ticker>): Quote[] {
  return LIVE_INSTRUMENTS.map(item => {
    const key = Object.keys(result).find(k => k === item.pair || k === `X${item.pair.replace(/USD$/, 'ZUSD')}`);
    const ticker = key ? result[key] : undefined;
    if (!ticker) throw new Error(`Missing quote for ${item.symbol}`);
    const price = Number(ticker.c[0]), open = Number(ticker.o);
    const bid = Number(ticker.b?.[0]), ask = Number(ticker.a?.[0]);
    const q = { symbol: item.symbol, price, open, high: Number(ticker.h[1]), low: Number(ticker.l[1]), volume: Number(ticker.v[1]), change: (price / open - 1) * 100, ...(Number.isFinite(bid) && bid > 0 ? { bid } : {}), ...(Number.isFinite(ask) && ask > 0 ? { ask } : {}) };
    if (!Object.values(q).filter(v => typeof v === 'number').every(Number.isFinite) || price <= 0 || open <= 0) throw new Error('Invalid provider quote');
    return q;
  });
}
export async function getQuotes(mode: FeedMode, selectedSymbol?: string, watched: string[] = []): Promise<Quote[]> {
  if (mode === 'demo') return demoQuotes();
  const requested = [...new Set([...(selectedSymbol ? [selectedSymbol] : []), ...watched])];
  const requestedSet = new Set(requested);
  const needKraken = requested.length === 0 || LIVE_INSTRUMENTS.some(i => requestedSet.has(i.symbol));
  const needDelta = requested.length === 0 || DELTA_INSTRUMENTS.some(i => requestedSet.has(i.symbol));
  const qualified = requested.filter(symbol => {
    const parsed = parseMarketKey(symbol);
    return !!parsed && parsed.provider !== 'backtest' && parsed.provider !== 'oanda';
  });
  const oandaMarkets = requested.filter(symbol => parseMarketKey(symbol)?.provider === 'oanda');
  const results = await Promise.allSettled([
    ...(needKraken ? [kraken<Record<string, Ticker>>(`Ticker?pair=${LIVE_INSTRUMENTS.map(i => i.pair).join(',')}`).then(decodeKrakenQuotes)] : []),
    ...(needDelta ? [getDeltaQuotes()] : []),
    ...qualified.map(async symbol => {const {getExchangeQuote}=await import('./exchange-data');return [await getExchangeQuote(symbol)];}),
  ]);
  const oandaResults = await Promise.allSettled(oandaMarkets.map(async symbol => {
    const parsed = parseMarketKey(symbol)!;
    // Quotes are keyed by the chart's market symbol, so the adapter result is relabeled.
    return [{ ...await getOandaQuote(parsed.base + '/' + parsed.quote), symbol }];
  }));
  const backtestMarkets = [...new Set([...(selectedSymbol ? [selectedSymbol] : []), ...watched])].filter(symbol => parseMarketKey(symbol)?.provider === 'backtest');
  // The archive has no live feed: a quote built from its latest bars keeps the
  // selected market and watchlist rows usable while viewing recorded data.
  const backtestResults = await Promise.allSettled(backtestMarkets.map(async symbol => {
    const info = await backtestInfo();
    const latest = Object.values(info.tfs).flat().sort().at(-1);
    if (!latest) throw new Error('Backtest archive is empty.');
    const dayStart = Math.floor(Date.parse(latest + 'T00:00:00Z') / 1000);
    const candles = await backtestCandles('60', dayStart, dayStart + 86399, ['OPEN', 'HIGH', 'LOW', 'CLOSE', 'VOLUME'], true);
    const last = candles.at(-1);
    if (!last) throw new Error(`No ${BACKTEST_SYMBOL} bars in the archive for ${latest}.`);
    const open = candles[0].open;
    return [{ symbol, price: last.close, open, high: Math.max(...candles.map(candle => candle.high)), low: Math.min(...candles.map(candle => candle.low)), volume: candles.reduce((sum, candle) => sum + candle.volume, 0), change: (last.close / open - 1) * 100 }];
  }));
  const quotes = results.flatMap(result => result.status === 'fulfilled' ? result.value : []).concat(oandaResults.flatMap(result => result.status === 'fulfilled' ? result.value : []), backtestResults.flatMap(result => result.status === 'fulfilled' ? result.value : []));
  if (!quotes.length || selectedSymbol && !quotes.some(quote => quote.symbol === selectedSymbol)) {
    const selectedProvider = selectedSymbol ? parseMarketKey(selectedSymbol)?.provider : undefined;
    const prioritized = selectedProvider === 'oanda'
      ? [...oandaResults, ...results]
      : selectedProvider === 'backtest'
        ? [...backtestResults, ...results]
        : [...results, ...oandaResults, ...backtestResults];
    const failed = prioritized.find(result => result.status === 'rejected');
    throw new Error(failed?.status === 'rejected' ? String(failed.reason?.message ?? failed.reason) : `No live quote for ${selectedSymbol}`);
  }
  return quotes;
}
