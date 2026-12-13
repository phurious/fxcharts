import type { Candle, Interval, Quote } from '../lib/types';
import { intervalMinutes, intervalStart } from '../lib/timeframes';

// Oanda REST v20 (practice or live depending on FXCHARTS_OANDA_ENV).
// Polling adapter: forex has no free websocket, so the chart polls
// /api/market with pollingSeconds and we serve fresh candles per request.
const HOSTS = { practice: 'https://api-fxpractice.oanda.com', live: 'https://api-fxtrade.oanda.com' } as const;
const GRANULARITY: Record<string, string> = { '5': 'M5', '15': 'M15', '30': 'M30', '60': 'H1', '240': 'H4', '1440': 'D', '10080': 'W', '1M': 'M' };

export function oandaConfig() {
  const token = process.env.FXCHARTS_OANDA_TOKEN ?? process.env.OANDA_API_TOKEN;
  const accountId = process.env.FXCHARTS_OANDA_ACCOUNT_ID ?? process.env.OANDA_ACCOUNT_ID;
  const environment = (process.env.FXCHARTS_OANDA_ENV as keyof typeof HOSTS | undefined) ?? 'practice';
  if (!token || !accountId) throw new Error('Oanda credentials missing. Set FXCHARTS_OANDA_TOKEN and FXCHARTS_OANDA_ACCOUNT_ID in .env.local.');
  return { token, accountId, host: HOSTS[environment] };
}

// EURUSD -> EUR_USD (Oanda instrument format)
export function oandaInstrument(symbol: string): string {
  return symbol.replace('/', '_');
}

async function oandaRequest<T>(path: string): Promise<T> {
  const { token, host } = oandaConfig();
  const response = await fetch(host + path, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Oanda API ${response.status}: ${body.slice(0, 200) || response.statusText}`);
  }
  return await response.json() as T;
}

type CandleResponse = { instrument: string; candles: { time: string; volume: number; bid?: { o: string; h: string; l: string; c: string }; ask?: { o: string; h: string; l: string; c: string }; mid?: { o: string; h: string; l: string; c: string }; complete: boolean }[] };

export async function getOandaCandles(symbol: string, interval: Interval, count = 500, price: 'M' | 'B' | 'A' = 'M', until?: number): Promise<Candle[]> {
  const instrument = oandaInstrument(symbol);
  const granularity = GRANULARITY[interval];
  if (!granularity) throw new Error(`Oanda does not support this timeframe (${interval}).`);
  // v20 puts the instrument in the path; only granularity/count/price are query parameters.
  const query = new URLSearchParams({ granularity, count: String(Math.min(count, 5000)), price });
  // v20 pages backwards from "now" unless a cursor is given; the ISO form of
  // the exclusive upper bound keeps older windows reachable for deep history.
  if (until) query.set('to', new Date(until * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'));
  const body = await oandaRequest<CandleResponse>(`/v3/instruments/${instrument}/candles?${query}`);
  const rows = body.candles ?? [];
  const step = intervalMinutes(interval) * 60;
  const candles: Candle[] = [];
  for (const row of rows) {
    const values = row.mid ?? row.bid ?? row.ask;
    if (!values || row.complete === false) continue;
    const time = Math.floor(new Date(row.time + (row.time.endsWith('Z') ? '' : 'Z')).getTime() / 1000);
    const open = Number(values.o), high = Number(values.h), low = Number(values.l), close = Number(values.c);
    if (![open, high, low, close].every(Number.isFinite)) continue;
    candles.push({ time: intervalStart(time, interval), open, high, low, close, volume: row.volume ?? 0 });
  }
  // Oanda can return duplicate or out-of-order bars around DST boundaries.
  const unique = new Map<number, Candle>();
  for (const candle of candles) unique.set(candle.time, candle);
  return [...unique.values()].sort((a, b) => a.time - b.time);
}

export async function getOandaQuote(symbol: string): Promise<Quote> {
  const instrument = oandaInstrument(symbol);
  const body = await oandaRequest<{ prices: { instrument: string; time: string; bids: { price: string }[]; asks: { price: string }[]; closeoutBid?: string; closeoutAsk?: string; status: string }[] }>(`/v3/accounts/${oandaConfig().accountId}/pricing?instruments=${instrument}`);
  const price = body.prices?.[0];
  if (!price) throw new Error(`No Oanda price for ${symbol}.`);
  const bid = Number(price.closeoutBid ?? price.bids?.[0]?.price), ask = Number(price.closeoutAsk ?? price.asks?.[0]?.price);
  // Dormant accounts and off-hours instruments report status non-tradeable but
  // still carry valid bid/ask — a chart can display those prices.
  if (![bid, ask].every(Number.isFinite) || bid <= 0 || ask <= 0) throw new Error(`No tradable Oanda price for ${symbol} (${price.status}).`);
  return { symbol, price: (bid + ask) / 2, bid, ask, change: 0, open: (bid + ask) / 2, high: (bid + ask) / 2, low: (bid + ask) / 2, volume: 0 };
}
