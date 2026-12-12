// Compatibility boundary: historical market data is never stored in a database.
// Ignore legacy backend flags so an older environment cannot re-enable collection.
import type { Candle, Interval, MarketObservation, PublicTrade } from '../lib/types';
import type { HistoryInfo } from '../lib/history';
import { HttpError } from './http';
export { historyMarketKey } from '../lib/history-market';
export async function archiveCandles(_symbol: string, _interval: Interval, _candles: Candle[]): Promise<void> {}
export async function archiveMarketObservation(_symbol: string, _value: MarketObservation): Promise<void> {}
export async function archiveMarketTrades(_symbol: string, _trades: PublicTrade[]): Promise<void> {}
export async function readArchivedCandles(_symbol: string, _interval: Interval, _options: { start?: number; before?: number; limit?: number } = {}): Promise<Candle[]> { return []; }
export async function readMarketTrades(symbol: string, before = Date.now(), limit = 1000): Promise<PublicTrade[]> {
  return (await import('./market-intel')).marketTradeHistory(symbol, before, limit);
}
export async function readMarketObservations(symbol: string, before = Date.now(), limit = 500): Promise<MarketObservation[]> {
  return (await import('./market-intel')).marketObservationHistory(symbol, before, limit);
}
export async function historyInfo(_symbol: string, _interval: Interval): Promise<HistoryInfo> {
  return { count: 0, earliest: null, latest: null, gaps: 0, tracking: false, workerUpdated: null, workerError: null, storage: 'disabled' };
}
export async function setHistoryTracking(symbol: string, interval: Interval, enabled: boolean): Promise<HistoryInfo> {
  if (enabled) throw new HttpError('Historical database collection is disabled. Candles are fetched directly from the exchange.', 410);
  return historyInfo(symbol, interval);
}
export async function activeHistoryTargets(): Promise<{ symbol: string; interval: Interval }[]> { return []; }
export async function historyWorkerHeartbeat(_symbol: string, _interval: Interval, _error: string | null): Promise<void> {}
export async function checkedHistoryWindow(_symbol: string, _interval: Interval, _start: number, _end: number): Promise<undefined> { return undefined; }
export async function markHistoryWindow(_symbol: string, _interval: Interval, _start: number, _end: number, _reason?: string): Promise<void> {}
