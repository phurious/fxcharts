import type { Candle } from './types';
export type HistoryInfo = { count: number; earliest: number | null; latest: number | null; gaps: number; tracking: boolean; workerUpdated: number | null; workerError: string | null; storage?: 'disabled' };
export type HistoryPage = { candles: Candle[]; info?: HistoryInfo; nextBefore: number; source: 'exchange'; limitReason?: string };
export function mergeCandles(older: Candle[], newer: Candle[]): Candle[] {
  const byTime = new Map(older.map(candle => [candle.time, candle]));
  for (const candle of newer) byTime.set(candle.time, candle);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}
