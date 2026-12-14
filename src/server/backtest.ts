import type { Candle, Interval } from '../lib/types';
import { intervalMinutes, intervalSeconds } from '../lib/timeframes';
import { pineWorkerCall } from './pine-worker';

const backtestStep = (interval: Interval) => Math.max(1, Math.round(intervalSeconds(interval)));

// Historical forex data from D:/pybot/backtest_data — DuckDB candle/indicator
// files (YYYY-MM-DD_EUR_USD_TF.db) and tick parquet files, served by
// pine/worker.py in-process (same subprocess as the Pine engine).
export const BACKTEST_SYMBOL = 'EUR/USD';

export function backtestMarketKey(_interval: Interval): string {
  return 'backtest:' + BACKTEST_SYMBOL;
}

type QueryRow = Record<string, number | string | null>;
type QueryResponse = { ok: true; rows: QueryRow[]; columns: string[]; skipped?: string[]; truncated?: boolean };
type InfoResponse = { ok: true; root: string; tfs: Record<string, string[]> };

// Timeframe codes present in the db filenames: D1 H1 H4 M1 M2 M3 M4 M5 M10 M15 M30 S1 S5 S15 S30.
const TF_BY_MINUTES: Record<number, string> = { 1: 'M1', 2: 'M2', 3: 'M3', 4: 'M4', 5: 'M5', 10: 'M10', 15: 'M15', 30: 'M30', 60: 'H1', 240: 'H4', 1440: 'D1' };
const TF_BY_SECONDS: Record<string, string> = { '1S': 'S1', '5S': 'S5', '15S': 'S15', '30S': 'S30' };

export function backtestTf(interval: Interval): string {
  if (TF_BY_SECONDS[interval]) return TF_BY_SECONDS[interval];
  const tf = TF_BY_MINUTES[intervalMinutes(interval)];
  if (tf) return tf;
  throw new Error(`Backtest data has no files for timeframe ${interval}. Available: S1-S30, M1-M30, H1, H4, D1.`);
}

export async function backtestInfo(): Promise<InfoResponse> {
  return await pineWorkerCall<InfoResponse>('bt-info', { symbol: 'EUR_USD' });
}

export async function backtestColumns(tf = 'M1'): Promise<string[]> {
  const response = await pineWorkerCall<{ ok: true; columns: string[] }>('bt-columns', { tf });
  return response.columns;
}

export async function backtestTicks(date: string, startMs?: number, endMs?: number): Promise<{ timeMs: number; price: number }[]> {
  const response = await pineWorkerCall<{ ok: true; rows: { t: number; tMs?: number; p: number | null }[] }>('bt-ticks', {
    date,
    ...(startMs !== undefined ? { startMs } : {}),
    ...(endMs !== undefined ? { endMs } : {}),
  });
  return response.rows
    .filter((row): row is { t: number; tMs?: number; p: number } => typeof row.p === 'number' && Number.isFinite(row.p) && row.p > 0)
    .map(row => ({ timeMs: typeof row.tMs === 'number' ? row.tMs : Math.round(row.t * 1000), price: row.p }));
}

export async function backtestTickDates(): Promise<string[]> {
  const response = await pineWorkerCall<{ ok: true; dates: string[] }>('bt-tick-dates', {});
  return response.dates;
}

// Ticks across a millisecond window [startMs, endMs): preserves all intra-second
// recorded ticks (up to 4+/sec) with mid-price precision.
export async function backtestTicksRange(startMs: number, endMs: number, maxDays = 8): Promise<{ timeMs: number; price: number }[]> {
  const dates = (await backtestTickDates()).filter(date => {
    const dayMs = Date.parse(date + 'T00:00:00Z');
    return dayMs + 86_400_000 > startMs && dayMs < endMs;
  }).slice(-maxDays);
  if (!dates.length) return [];
  const rows: { timeMs: number; price: number }[] = [];
  for (const date of dates) {
    const ticks = await backtestTicks(date, startMs, endMs);
    rows.push(...ticks);
  }
  rows.sort((a, b) => a.timeMs - b.timeMs);
  const out: { timeMs: number; price: number }[] = [];
  let lastMs = -1;
  for (const tick of rows) {
    if (tick.timeMs < startMs || tick.timeMs >= endMs) continue;
    const safeMs = tick.timeMs <= lastMs ? lastMs + 1 : tick.timeMs;
    lastMs = safeMs;
    out.push({ timeMs: safeMs, price: tick.price });
  }
  return out.slice(-100_000);
}

// Bars across [start, end] epoch seconds (UTC).
export async function backtestCandles(interval: Interval, start: number, end: number, columns: string[] = ['OPEN', 'HIGH', 'LOW', 'CLOSE', 'VOLUME'], group = false): Promise<Candle[]> {
  const tf = backtestTf(interval);
  const step = backtestStep(interval);
  const response = await pineWorkerCall<QueryResponse>('bt-query', {
    tf,
    columns,
    group,
    start: new Date(start * 1000).toISOString().slice(0, 10),
    end: new Date(end * 1000).toISOString().slice(0, 10),
  });
  const unique = new Map<number, Candle>();
  for (const row of response.rows) {
    const rawTime = Number(row.t);
    const open = Number(row.OPEN ?? row.open);
    const high = Number(row.HIGH ?? row.high);
    const low = Number(row.LOW ?? row.low);
    const close = Number(row.CLOSE ?? row.close);
    const volume = Number(row.VOLUME ?? row.volume ?? 0);
    if (![rawTime, open, high, low, close].every(Number.isFinite) || close <= 0) continue;
    const time = Math.floor(rawTime / step) * step;
    if (time < start || time > end) continue;
    unique.set(time, { time, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close, volume: Number.isFinite(volume) && volume >= 0 ? volume : 0 });
  }
  return [...unique.values()].sort((a, b) => a.time - b.time);
}

// Initial chart snapshot: loads the latest recorded days for `tf` so seconds,
// minutes, hours, and daily timeframes all open with a full ~500-2000 bar window.
export async function backtestCandlesRange(interval: Interval, _start: number, _end: number, maxDays = 30): Promise<Candle[]> {
  const tf = backtestTf(interval);
  const info = await backtestInfo();
  const dates = info.tfs[tf] ?? [];
  if (!dates.length) throw new Error(`No backtest files for EUR_USD ${tf}.`);
  const step = backtestStep(interval);
  // Scale day count by timeframe: 2 days of S1 (~172k rows -> ~80k bars), 5 days of S5/S15/S30,
  // up to 30 days for M1-M30 and 180 days for H1/H4/D1.
  const daysNeeded = step <= 1 ? 2 : step <= 30 ? 5 : step <= 300 ? 12 : step <= 1800 ? maxDays : 180;
  const selectedDates = dates.slice(-daysNeeded);
  const rangeStart = Math.floor(Date.parse(selectedDates[0] + 'T00:00:00Z') / 1000);
  const rangeEnd = Math.floor(Date.parse(selectedDates.at(-1)! + 'T00:00:00Z') / 1000) + 86399;
  const candles = await backtestCandles(interval, rangeStart, rangeEnd, ['OPEN', 'HIGH', 'LOW', 'CLOSE', 'VOLUME'], true);
  return candles.slice(-2000);
}

// Historical page strictly older than `before` (epoch seconds), seamlessly stepping
// across weekend/holiday date gaps using the recorded date index.
export async function backtestCandlesBefore(interval: Interval, before: number, targetBars = 500): Promise<{ candles: Candle[]; nextBefore: number }> {
  const tf = backtestTf(interval);
  const info = await backtestInfo();
  const dates = info.tfs[tf] ?? [];
  if (!dates.length) return { candles: [], nextBefore: 0 };
  const beforeDay = new Date(before * 1000).toISOString().slice(0, 10);
  const eligible = dates.filter(d => d <= beforeDay);
  if (!eligible.length) return { candles: [], nextBefore: 0 };
  const step = backtestStep(interval);
  const daysPerBatch = step <= 1 ? 2 : step <= 30 ? 4 : step <= 300 ? 7 : step <= 1800 ? 20 : 120;
  const slice = eligible.slice(-daysPerBatch);
  const rangeStart = Math.floor(Date.parse(slice[0] + 'T00:00:00Z') / 1000);
  const candles = (await backtestCandles(interval, rangeStart, before - 1, ['OPEN', 'HIGH', 'LOW', 'CLOSE', 'VOLUME'], true))
    .filter(c => c.time < before);
  const trimmed = candles.slice(-targetBars);
  const nextBefore = trimmed.length ? trimmed[0].time : rangeStart;
  return { candles: trimmed, nextBefore };
}
