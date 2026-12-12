import { DELTA_INSTRUMENTS } from '../lib/instruments';
import { intervalMinutes } from '../lib/timeframes';
import type { Candle, Interval, Quote } from '../lib/types';

export const DELTA_RESOLUTIONS: Record<string, string> = {
  '1': '1m', '5': '5m', '15': '15m', '60': '1h', '240': '4h', '1440': '1d',
};
const cache = new Map<string, { expiry: number; result: unknown }>();
const pending = new Map<string, Promise<unknown>>();

async function delta(path: string, lifetime: number): Promise<unknown> {
  const saved = cache.get(path);
  if (saved && saved.expiry > Date.now()) return saved.result;
  const existing = pending.get(path);
  if (existing) return existing;
  const request = (async () => {
    const response = await fetch(`https://api.india.delta.exchange/v2/${path}`, {
      signal: AbortSignal.timeout(10000), cache: 'no-store',
      headers: { Accept: 'application/json', 'User-Agent': 'FirstChartView/0.1' },
    });
    if (!response.ok) throw new Error(`Delta India returned ${response.status}`);
    const body = await response.json() as { success?: boolean; result?: unknown };
    if (body.success !== true || body.result === undefined) throw new Error('Delta India returned invalid market data');
    for (const [key, entry] of cache) if (entry.expiry <= Date.now()) cache.delete(key);
    cache.set(path, { expiry: Date.now() + lifetime, result: body.result });
    return body.result;
  })();
  pending.set(path, request);
  try { return await request; } finally { pending.delete(path); }
}

export function decodeDeltaQuotes(result: unknown): Quote[] {
  if (!Array.isArray(result)) throw new Error('Delta India returned invalid quotes');
  return DELTA_INSTRUMENTS.map(item => {
    const value = result.find(row => row?.symbol === item.deltaSymbol);
    if (!value) throw new Error(`Missing Delta India quote for ${item.symbol}`);
    const price = Number(value.close), open = Number(value.open);
    const high = Number(value.high), low = Number(value.low);
    const volume = Number(value.size ?? value.volume);
    if (![price, open, high, low, volume].every(Number.isFinite) || price <= 0 || open <= 0 || low <= 0 || high < low || volume < 0) {
      throw new Error(`Invalid Delta India quote for ${item.symbol}`);
    }
    const bid = Number(value.quotes?.best_bid), ask = Number(value.quotes?.best_ask);
    return { symbol: item.symbol, price, open, high, low, volume, change: (price / open - 1) * 100,
      ...(Number.isFinite(bid) && bid > 0 ? { bid } : {}),
      ...(Number.isFinite(ask) && ask > 0 ? { ask } : {}),
    };
  });
}

export function decodeDeltaCandles(result: unknown): Candle[] {
  if (!Array.isArray(result)) throw new Error('Delta India returned invalid candles');
  const unique = new Map<number, Candle>();
  for (const row of result) {
    if (!row || typeof row !== 'object') continue;
    const candle = { time: Number(row.time), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume) };
    if (Object.values(candle).every(Number.isFinite) && candle.time > 0 && candle.open > 0 && candle.close > 0 && candle.low > 0 && candle.volume >= 0 && candle.high >= Math.max(candle.open, candle.close) && candle.low <= Math.min(candle.open, candle.close)) unique.set(candle.time, candle);
  }
  const candles = [...unique.values()].sort((a, b) => a.time - b.time);
  if (!candles.length) throw new Error('Delta India returned no valid historical candles');
  return candles;
}

export async function getDeltaCandles(symbol: string, interval: Interval): Promise<Candle[]> {
  const end = Math.floor(Date.now() / 1000);
  // Round the query end to the current bar so simultaneous callers share history.
  const barEnd = Math.floor(end / (intervalMinutes(interval) * 60)) * intervalMinutes(interval) * 60;
  const start = barEnd - intervalMinutes(interval) * 60 * 1200;
  const query = new URLSearchParams({ symbol, resolution: DELTA_RESOLUTIONS[interval], start: String(start), end: String(barEnd) });
  return decodeDeltaCandles(await delta(`history/candles?${query}`, 12000));
}

export async function getDeltaQuotes(): Promise<Quote[]> {
  const symbols = DELTA_INSTRUMENTS.map(item => item.deltaSymbol).join(',');
  return decodeDeltaQuotes(await delta(`tickers/${symbols}`, 4000));
}
