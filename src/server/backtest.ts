import type { Candle, Interval } from '../lib/types';
import { intervalMinutes, intervalStart } from '../lib/timeframes';
import { pineWorkerCall } from './pine-worker';

// Seconds frames (S1-S30) use interval values 1-30 as seconds, not minutes.
const backtestStep = (interval: Interval) => TF_BY_INTERVAL[interval] ? Number(interval) : intervalMinutes(interval) * 60;

// Historical forex data from D:/pybot/backtest_data — DuckDB candle/indicator
// files (YYYY-MM-DD_EUR_USD_TF.db) and tick parquet files, served by
// pine/worker.py in-process (same subprocess as the Pine engine).
export const BACKTEST_SYMBOL = 'EUR/USD';

export function backtestMarketKey(interval: Interval): string {
  return 'backtest:' + BACKTEST_SYMBOL;
}

type QueryRow = Record<string, number | string | null>;
type QueryResponse = { ok: true; rows: QueryRow[]; columns: string[]; skipped?: string[]; truncated?: boolean };
type InfoResponse = { ok: true; root: string; tfs: Record<string, string[]> };

// Timeframe codes present in the db filenames: D1 H1 H4 M1 M2 M3 M4 M5 M10 M15 M30 S1 S5 S15 S30.
const TF_BY_MINUTES: Record<number, string> = { 1: 'M1', 2: 'M2', 3: 'M3', 4: 'M4', 5: 'M5', 10: 'M10', 15: 'M15', 30: 'M30', 60: 'H1', 240: 'H4', 1440: 'D1' };
const TF_BY_INTERVAL: Record<string, string> = { '1': 'S1', '5': 'S5', '15': 'S15', '30': 'S30' };

export function backtestTf(interval: Interval): string {
  if (TF_BY_INTERVAL[interval]) return TF_BY_INTERVAL[interval];
  const tf = TF_BY_MINUTES[intervalMinutes(interval)];
  if (tf) return tf;
  throw new Error(`Backtest data has no files for timeframe ${interval}. Available: M1-M30, H1, H4, D1, S1-S30.`);
}

export async function backtestInfo(): Promise<InfoResponse> {
  const _t = Date.now();
  return await pineWorkerCall<InfoResponse>('bt-info', { symbol: 'EUR_USD' });
}

export async function backtestColumns(): Promise<string[]> {
  const response = await pineWorkerCall<{ ok: true; columns: string[] }>('bt-columns', { tf: 'M1' });
  return response.columns;
}

export async function backtestTicks(date: string): Promise<{ time: number; price: number }[]> {
  const response = await pineWorkerCall<{ ok: true; rows: { t: number; p: number }[] }>('bt-ticks', { date });
  return response.rows.map(row => ({ time: row.t, price: row.p }));
}

export async function backtestTickDates(): Promise<string[]> {
  const response = await pineWorkerCall<{ ok: true; dates: string[] }>('bt-tick-dates', {});
  return response.dates;
}

// Ticks across a day range: one bt-ticks call per recorded day (the worker
// serializes Pine requests anyway), deduplicated and capped in [start, end).
export async function backtestTicksRange(start: number, end: number, maxDays = 8): Promise<{ time: number; price: number }[]> {
  const dates = (await backtestTickDates()).filter(date => {
    const day = Date.parse(date + 'T00:00:00Z') / 1000;
    return day + 86400 > start && day < end;
  }).slice(-maxDays);
  if (!dates.length) return [];
  const rows: { time: number; price: number }[] = [];
  for (const date of dates) {
    const ticks = await backtestTicks(date);
    rows.push(...ticks);
  }
  const unique = new Map<number, number>();
  for (const tick of rows) if (tick.time >= start && tick.time < end) unique.set(tick.time, tick.price);
  return [...unique.entries()].map(([time, price]) => ({ time, price })).sort((a, b) => a.time - b.time).slice(-100000);
}

// One day of bars from one db file. start/end are epoch seconds (UTC).
export async function backtestCandles(interval: Interval, start: number, end: number, columns: string[] = ['OPEN', 'HIGH', 'LOW', 'CLOSE', 'VOLUME'], group = false): Promise<Candle[]> {
  const tf = backtestTf(interval);
  // Worker filters db files by date prefix (YYYY-MM-DD); start/end are file-day bounds.
  const response = await pineWorkerCall<QueryResponse>('bt-query', {
    tf, columns, group,
    start: new Date(start * 1000).toISOString().slice(0, 10),
    end: new Date(end * 1000).toISOString().slice(0, 10),
  });
  const rows = response.rows;
  const candles: Candle[] = [];
  for (const row of rows) {
    const time = Number(row.t);
    const open = Number(row.OPEN), high = Number(row.HIGH), low = Number(row.LOW), close = Number(row.CLOSE), volume = Number(row.VOLUME ?? 0);
    if (![open, high, low, close].every(Number.isFinite) || close <= 0) continue;
    candles.push({ time: Math.floor(time / backtestStep(interval)) * backtestStep(interval), open, high, low, close, volume });
  }
  const unique = new Map<number, Candle>();
  for (const candle of candles) unique.set(candle.time, candle);
  return [...unique.values()].sort((a, b) => a.time - b.time);
}

// Multi-day range: one bt-query — the worker attaches every db file whose date
// prefix falls in the window and concatenates rows in ascending time order.
export async function backtestCandlesRange(interval: Interval, start: number, end: number, maxDays = 30): Promise<Candle[]> {
  const tf = backtestTf(interval);
  const info = await backtestInfo();
  const dates = info.tfs[tf] ?? [];
  if (!dates.length) throw new Error(`No backtest files for EUR_USD ${tf}.`);
  const step = backtestStep(interval);
  const candles = await backtestCandles(interval, start, end, undefined, true);
  const unique = new Map<number, Candle>();
  for (const candle of candles) unique.set(candle.time, candle);
  const collected = [...unique.values()].sort((a, b) => a.time - b.time);
  // Keep the most recent `maxDays` worth of bars (rows arrive ascending).
  const capped = collected.slice(-2000);
  return capped.filter((candle, index) => index === 0 || candle.time - capped[index - 1].time === step);
}
