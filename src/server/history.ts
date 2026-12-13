import { fetchMarketCandles, resolveExchangeMarket } from './exchange-data';
import { intervalEnd, intervalStart, shiftInterval, sourceInterval } from '../lib/timeframes';
import { historyMarketKey } from '../lib/history-market';
import { parseMarketKey } from '../lib/markets';
import type { Candle, Interval } from '../lib/types';
import { mergeCandles, type HistoryPage } from '../lib/history';
import { backtestCandles } from './backtest';
const pending = new Map<string, Promise<HistoryPage>>();
export async function getHistoryPage(symbol: string, interval: Interval, before: number): Promise<HistoryPage> {
  const parsed = parseMarketKey(symbol);
  if (parsed?.provider === 'backtest') {
    const end = intervalStart(before, interval), start = Math.max(0, shiftInterval(end, interval, -500));
    const candles = await backtestCandles(interval, start, end, ['OPEN', 'HIGH', 'LOW', 'CLOSE', 'VOLUME'], true);
    return { candles, nextBefore: start, source: 'exchange' as const };
  }
  const end = intervalStart(before, interval), start = Math.max(0, shiftInterval(end, interval, -500)), key = historyMarketKey(symbol);
  const requestKey = key + '|' + interval + '|' + end;
  if (pending.has(requestKey)) return pending.get(requestKey)!;
  if (pending.size >= 8) throw new Error('Historical requests are busy. Try again shortly.');
  const task = (async () => {
    let cursor = start, reason: string | undefined;
    let candles: Candle[] = [];
    const handle = await resolveExchangeMarket(key);
    try {
      if (!sourceInterval(handle.exchange.timeframes, interval)) throw new Error('This exchange does not support the selected timeframe.');
      for (let page = 0; page < 10 && cursor < end; page++) {
        const rows = await fetchMarketCandles(handle, interval, cursor);
        if (!rows.length) break;
        const older = rows.filter(candle => candle.time >= cursor && candle.time < end);
        if (!older.length) {
          if (rows.some(candle => candle.time >= end)) reason = handle.reference.provider === 'kraken'
            ? 'Kraken only exposes its recent OHLC window (about 720 bars). Older candles are unavailable from this source.'
            : 'This provider returned recent bars instead of the requested older history.';
          break;
        }
        candles = mergeCandles(candles, older);
        const next = intervalEnd(older.at(-1)!.time, interval);
        if (next <= cursor) break;
        cursor = next;
      }
      return { candles, nextBefore: start, source: 'exchange' as const, ...(reason ? { limitReason: reason } : {}) };
    } finally { handle.release(); }
  })();
  pending.set(requestKey, task);
  try { return await task; } finally { pending.delete(requestKey); }
}
export async function collectHistory(_symbol: string, _interval: Interval): Promise<void> {
  // Kept for older worker entry points; database collection is permanently disabled.
}
