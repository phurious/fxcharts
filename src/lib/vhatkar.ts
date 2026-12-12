// This source code is subject to the terms of the Mozilla Public License 2.0
// at https://mozilla.org/MPL/2.0/
// © Vhatkar — edited for volume-strength S/R coloring. Native port for FirstChartView.
import type { Candle, VhatkarSettings } from './types';
import { intervalMinutes } from './timeframes';
import { closes, rsi } from './indicators';

export const DEFAULT_VHATKAR: VhatkarSettings = { targetLines: 60, proximityATRMultiple: 5, showSidewaysRange: false, showPerformanceTable: true, session: 'auto', targetDisplay: 'trade-zones' };
export function parseVhatkarSettings(input: unknown): VhatkarSettings {
  if (!input || typeof input !== 'object') throw new Error('Invalid Vhatkar settings');
  const v = input as VhatkarSettings;
  if (!Number.isInteger(v.targetLines) || v.targetLines < 0 || v.targetLines > 556) throw new Error('Target Lines must be an integer from 0 to 556');
  if (!Number.isFinite(v.proximityATRMultiple) || v.proximityATRMultiple < 1 || v.proximityATRMultiple > 50) throw new Error('Volume Label Proximity must be from 1 to 50');
  if (typeof v.showSidewaysRange !== 'boolean' || typeof v.showPerformanceTable !== 'boolean' || !['auto', 'utc-24h', 'india-regular'].includes(v.session)) throw new Error('Invalid Vhatkar options');
  if (v.targetDisplay !== undefined && !['trade-zones', 'last-three'].includes(v.targetDisplay)) throw new Error('Invalid target display');
  return { targetLines: v.targetLines, proximityATRMultiple: v.proximityATRMultiple, showSidewaysRange: v.showSidewaysRange, showPerformanceTable: v.showPerformanceTable, session: v.session, targetDisplay: v.targetDisplay ?? 'trade-zones' };
}
export function vhatkarSession(symbol: string, setting: VhatkarSettings['session']) {
  return setting === 'auto' ? ['NIFTY50', 'BANKNIFTY', 'SENSEX', 'CNXFIN', 'RELIANCE', 'AXISBANK', 'HDFCBANK', 'ICICIBANK', 'BAJFINANCE', 'NIFTY_FUT', 'BANK_FUT', 'RELIANCE_FUT'].includes(symbol) ? 'india-regular' : 'utc-24h' : setting;
}
/** Wilder ATR, including the first bar's high-low, with no fabricated warm-up. */
export function atr(candles: Candle[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period < 1) throw new Error('Period must be a positive integer');
  let sum = 0, value: number | null = null;
  return candles.map((c, i) => {
    const previous = candles[i - 1]?.close;
    const tr = previous === undefined ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
    if (i < period) { sum += tr; if (i === period - 1) value = sum / period; }
    else value = (value! * (period - 1) + tr) / period;
    return value;
  });
}
export type VhatkarBar = { time: number; index: number; first: boolean; counter: number; upForce: number | null; downForce: number | null; highUp: number | null; pivot: number | null; pivotHigh: number | null; pivotLow: number | null; atr14: number | null; sessionATR: number | null; movementPercent: number | null; direction: 'long' | 'short' | null; stop: number | null; targets: (number | null)[] };
export type VhatkarLevel = { id: number; startIndex: number; createdIndex: number; price: number; creationVolume: number; state: 'default' | 'fast' | 'slow'; ratio: number | null; labelIndex: number | null };
export type VhatkarResult = { bars: VhatkarBar[]; levels: VhatkarLevel[]; warnings: string[]; session: 'utc-24h' | 'india-regular' };
export type VhatkarTradeSection = { startIndex: number; endIndex: number; direction: 'long' | 'short'; entry: number; stop: number | null; targets: (number | null)[] };
/** Visual sections, not executed trades. Values come only from that bar's
 * calculation; direction/entry/ATR/daily-range changes start a new section. */
export function vhatkarTradeSections(bars: VhatkarBar[]): VhatkarTradeSection[] {
  const sections: VhatkarTradeSection[] = [];
  let active: VhatkarTradeSection | null = null;
  for (const bar of bars) {
    if (!bar.direction || bar.pivot === null) { active = null; continue; }
    const same = active && active.endIndex === bar.index - 1 && active.direction === bar.direction && active.entry === bar.pivot && active.stop === bar.stop && active.targets.every((v, i) => v === bar.targets[i]);
    if (same) active!.endIndex = bar.index;
    else { active = { startIndex: bar.index, endIndex: bar.index, direction: bar.direction, entry: bar.pivot, stop: bar.stop, targets: [...bar.targets] }; sections.push(active); }
  }
  return sections;
}
/**
 * Native, chronological approximation of CustomScript's session.regular 1500-minute
 * anchor: daily UTC 24h or Kolkata 09:15–15:30. Display timezone is irrelevant.
 * Only fully observed prior sessions supply ranges; there is no daily lookahead.
 */
export function calculateVhatkar(candles: Candle[], interval: string, symbol: string, input = DEFAULT_VHATKAR, lastBarConfirmed = true): VhatkarResult {
  const settings = parseVhatkarSettings(input), session = vhatkarSession(symbol, settings.session);
  const warnings: string[] = [], bars: VhatkarBar[] = [], levels: VhatkarLevel[] = [];
  if (interval === '1440' || interval === 'D') warnings.push('Designed for intraday timeframes (5m, 15m, etc.), not daily charts.');
  if (!candles.length) return { bars, levels, warnings, session };
  if (candles.some(c => !Number.isFinite(c.volume) || c.volume < 0)) return { bars, levels, session, warnings: [...warnings, 'Volume data is missing or invalid; Vhatkar cannot be calculated.'] };
  if (!candles.some(c => c.volume > 0)) return { bars, levels, session, warnings: [...warnings, 'No positive volume in loaded history; Vhatkar cannot be calculated.'] };
  const a14 = atr(candles, 14), a100 = atr(candles, 100), momentum = new Map(rsi(closes(candles)).map(p => [p.time, p.value]));
  const offset = session === 'india-regular' ? 19800 : 0;
  const opening = session === 'india-regular' ? 9 * 3600 + 15 * 60 : 0;
  const closing = session === 'india-regular' ? 15 * 3600 + 30 * 60 : 86400;
  const step = intervalMinutes(interval) * 60;
  let day: number | null = null, counter = 0, regularDay: number | null = null;
  let numerator = 0, denominator = 0, vwapReady = false, highUp: number | null = null;
  let pivot: number | null = null, pivotHigh: number | null = null, pivotLow: number | null = null, sessionATR: number | null = null;
  let dailyHigh = -Infinity, dailyLow = Infinity, completeStart = false, lastRegularTime = 0;
  let movementPercent: number | null = null;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i], local = c.time + offset, currentDay = Math.floor(local / 86400), seconds = local - currentDay * 86400;
    const inRegular = seconds >= opening && seconds < closing;
    const newDay = currentDay !== day;
    if (newDay) {
      // A partial day must never masquerade as yesterday's full high/low.
      const completeEnd = day !== null && lastRegularTime + step >= day * 86400 + closing - offset;
      movementPercent = completeStart && completeEnd && dailyLow > 0 ? (dailyHigh - dailyLow) / dailyLow * 100 : null;
      dailyHigh = -Infinity; dailyLow = Infinity; completeStart = false;
      numerator = 0; denominator = 0;
      vwapReady = i > 0 || seconds === opening;
      day = currentDay;
    }
    const previousSeconds = i > 0 ? (candles[i - 1].time + offset) % 86400 : null;
    const first = inRegular && regularDay !== currentDay && (seconds === opening || i > 0 && (newDay || previousSeconds! < opening));
    if (first) {
      regularDay = currentDay; counter = 1; highUp = null; sessionATR = a100[i]; completeStart = seconds === opening;
      if (!vwapReady && seconds === opening) { numerator = 0; denominator = 0; vwapReady = true; }
    }
    else counter++;
    if (inRegular) {
      if (!first && completeStart && c.time - lastRegularTime > step) completeStart = false;
      dailyHigh = Math.max(dailyHigh, c.high); dailyLow = Math.min(dailyLow, c.low); lastRegularTime = c.time;
    }
    const signed = first ? 0 : c.close > c.open ? c.volume : c.close < c.open ? -c.volume : 0;
    numerator += signed * c.volume; denominator += c.volume;
    const upForce = vwapReady && denominator > 0 ? numerator / denominator : null;
    const previous = bars[i - 1]?.highUp ?? null;
    if (upForce !== null && regularDay !== null) highUp = Math.max(highUp ?? 0, Math.abs(upForce));
    const changed = highUp !== null && previous !== null && highUp !== previous;
    if (changed && !first) {
      pivotHigh = c.high; pivotLow = c.low;
      // CustomScript daily strings are nonnumeric; 60/240 are numeric and RSI-gated.
      const higher = interval !== '1440' && intervalMinutes(interval) > 29, value = momentum.get(c.time);
      if (!higher || value !== undefined && (value > 70 || value < 30)) pivot = c.close;
    }
    const direction = pivot === null || c.close === pivot ? null : c.close > pivot ? 'long' : 'short';
    const sign = direction === 'long' ? 1 : -1, factor = interval !== '1440' && intervalMinutes(interval) > 60 ? 5 : 1;
    const stop = direction && sessionATR !== null ? pivot! - sign * sessionATR : null;
    const targets = [.4, .7, 1.1].map(m => direction && movementPercent !== null ? pivot! + sign * pivot! * movementPercent / 100 * m * factor : null);
    bars.push({ time: c.time, index: i, first, counter, upForce, downForce: upForce === null ? null : -upForce, highUp, pivot, pivotHigh, pivotLow, atr14: a14[i], sessionATR, movementPercent, direction, stop, targets });
    // Match the original's one-item trim BEFORE creation, including N+1 size.
    if (settings.targetLines > 0 && levels.length > settings.targetLines) levels.shift();
    const h11 = bars[i - 11]?.highUp, h10 = bars[i - 10]?.highUp;
    if (h11 != null && h10 != null && h11 !== h10 && highUp !== null && highUp === previous && pivot !== null) {
      levels.push({ id: i, startIndex: i - 10, createdIndex: i, price: pivot, creationVolume: highUp, state: 'default', ratio: null, labelIndex: null });
      if (levels.length > 500) levels.shift(); // CustomScript's declared max_lines_count.
    }
    if (i < candles.length - 1 || lastBarConfirmed) for (const level of levels) {
      const near = a14[i] !== null && Math.abs(c.close - level.price) <= a14[i]! * settings.proximityATRMultiple;
      level.ratio = near && level.creationVolume > 0 && highUp !== null ? highUp / level.creationVolume : null;
      level.state = level.ratio === null ? 'default' : level.ratio > 1 ? 'fast' : 'slow';
      level.labelIndex = level.ratio === null ? null : i + 5;
    }
  }
  const last = bars.at(-1)!;
  if (!vwapReady || regularDay === null) warnings.push('History starts mid-session; waiting for an observed session start before calculating volume levels.');
  if (last.pivot === null) warnings.push('Pivot is warming up; higher intraday timeframes also require RSI(14) outside 30–70.');
  if (last.sessionATR === null) warnings.push('Stop unavailable: ATR(100) was not ready at the session start.');
  if (last.movementPercent === null) warnings.push('Targets unavailable: a complete previous session high/low is not loaded.');
  return { bars, levels, warnings, session };
}
