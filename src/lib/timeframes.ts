import type { Candle, Interval } from './types';
export const INTERVALS: { value: Interval; label: string }[] = [
  { value: '1', label: '1m' }, { value: '2', label: '2m' }, { value: '3', label: '3m' }, { value: '5', label: '5m' }, { value: '10', label: '10m' }, { value: '15', label: '15m' }, { value: '30', label: '30m' }, { value: '45', label: '45m' },
  { value: '60', label: '1h' }, { value: '120', label: '2h' }, { value: '180', label: '3h' }, { value: '240', label: '4h' },
  { value: '1440', label: 'D' }, { value: '10080', label: 'W' }, { value: '1M', label: 'M' }, { value: '3M', label: '3M' }, { value: '6M', label: '6M' },
];
export function isInterval(value: unknown): value is Interval {
  if (typeof value !== 'string') return false;
  if (/^(?:[1-9]|1[0-2])M$/.test(value)) return true;
  if (!/^[1-9]\d{0,5}$/.test(value)) return false;
  const minutes = Number(value);
  return minutes <= 1440 || minutes <= 525600 && minutes % 1440 === 0;
}
export const isCalendarInterval = (interval: string) => interval.endsWith('M');
export function parseIntervalInput(input: string): Interval | null {
  const text = input.trim(), match = /^([0-9]*)([mMhHdDwW]?)$/.exec(text);
  if (!match || !text) return null;
  const amount = Number(match[1] || 1), unit = match[2];
  if (!Number.isSafeInteger(amount) || amount < 1) return null;
  const multipliers: Record<string, number> = { h: 60, d: 1440, w: 10080 };
  const value = unit === 'M' ? String(amount) + 'M' : String(amount * (multipliers[unit.toLowerCase()] ?? 1));
  return isInterval(value) ? value : null;
}
export const intervalMinutes = (interval: string) => isCalendarInterval(interval) ? Number(interval.slice(0, -1)) * 43200 : Number(interval);
// Seconds intervals are provider-scoped: the same Interval value means seconds
// where a provider publishes Ns frames and minutes everywhere else.
export function intervalLabel(interval: Interval, seconds = false) {
  if (isCalendarInterval(interval)) return interval === '1M' ? 'M' : interval;
  if (seconds) return Number(interval) + 's';
  const minutes = Number(interval);
  return minutes < 60 || minutes % 60 ? minutes + 'm' : minutes < 1440 ? minutes / 60 + 'h' : minutes % 10080 === 0 ? (minutes === 10080 ? 'W' : minutes / 10080 + 'W') : minutes === 1440 ? 'D' : minutes / 1440 + 'D';
}
export function intervalDescription(interval: Interval, seconds = false) {
  const amount = seconds ? Number(interval) : intervalMinutes(interval);
  const unit = seconds ? 'second' : isCalendarInterval(interval) ? 'month' : intervalMinutes(interval) >= 10080 && intervalMinutes(interval) % 10080 === 0 ? 'week' : intervalMinutes(interval) >= 1440 ? 'day' : intervalMinutes(interval) >= 60 && intervalMinutes(interval) % 60 === 0 ? 'hour' : 'minute';
  return amount + ' ' + unit + (amount === 1 ? '' : 's');
}
export function intervalStart(time: number, interval: Interval): number {
  if (isCalendarInterval(interval)) {
    const months = Number(interval.slice(0, -1)), date = new Date(time * 1000), absolute = date.getUTCFullYear() * 12 + date.getUTCMonth(), bucket = Math.floor(absolute / months) * months;
    return Date.UTC(Math.floor(bucket / 12), bucket % 12, 1) / 1000;
  }
  const step = intervalMinutes(interval) * 60, offset = step >= 604800 && step % 604800 === 0 ? 345600 : 0;
  return Math.floor((time - offset) / step) * step + offset;
}
export function shiftInterval(time: number, interval: Interval, count: number) {
  if (!isCalendarInterval(interval)) return time + count * intervalMinutes(interval) * 60;
  const date = new Date(time * 1000);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count * Number(interval.slice(0, -1)), 1) / 1000;
}
export const intervalEnd = (time: number, interval: Interval) => shiftInterval(intervalStart(time, interval), interval, 1);
// A backtest archive frame list determines which seconds bars a provider serves.
const SECONDS_FRAMES: Record<string, string[]> = { backtest: ['1s', '5s', '15s', '30s'] };
export function intervalChoices(selected: Interval, custom: Interval[] = [], provider?: string) {
  const secondsFrames = provider ? SECONDS_FRAMES[provider] : undefined;
  const seconds = secondsFrames?.map(frame => frame.slice(0, -1) as Interval);
  const group = (value: Interval) => intervalMinutes(value) >= 1440 ? 2 : intervalMinutes(value) % 60 === 0 ? 1 : 0;
  const choices = [...new Set([...INTERVALS.map(item => item.value), ...custom.filter(isInterval), selected])].filter(value => !seconds?.includes(value) || !secondsFrames).sort((a, b) => group(a) - group(b) || intervalMinutes(a) - intervalMinutes(b)).map(value => ({ value, label: intervalLabel(value) }));
  return seconds ? [...seconds.sort((a, b) => Number(a) - Number(b)).map(value => ({ value, label: value + 's' })), ...choices] : choices;
}
export function timeframeCode(interval: Interval) {
  if (isCalendarInterval(interval)) return interval;
  const minutes = Number(interval);
  return minutes % 10080 === 0 ? minutes / 10080 + 'w' : minutes % 1440 === 0 ? minutes / 1440 + 'd' : minutes % 60 === 0 ? minutes / 60 + 'h' : minutes + 'm';
}
// Seconds intervals are provider-scoped: Interval '5' means 5 seconds where the
// provider publishes Ns frames (backtest archive), minutes everywhere else.
export const secondsProviders = new Set(['backtest']);
export const isSecondsInterval = (interval: Interval, provider?: string) => intervalMinutes(interval) < 60 && (!provider || secondsProviders.has(provider));
export function sourceInterval(timeframes: Record<string, unknown> | undefined, requested: Interval, seconds = false): Interval | null {
  if (!timeframes) return null;
  const available = (code: string) => Object.hasOwn(timeframes, code) && timeframes[code] !== undefined && timeframes[code] !== null;
  if (available(timeframeCode(requested))) return requested;
  // Ns frames resolve before the minute fallback so '5' hits '5s', not '5m'.
  if (seconds && available(Number(requested) + 's')) return requested;
  if (isCalendarInterval(requested) && available('1M')) return '1M';
  const target = intervalMinutes(requested);
  const candidates: Interval[] = ['1440', '240', '120', '60', '30', '15', '5', '3', '1'];
  return candidates.find(value => available(timeframeCode(value)) && (isCalendarInterval(requested) ? value === '1440' || 1440 % Number(value) === 0 : target % Number(value) === 0)) ?? null;
}
export function aggregateCandles(candles: Candle[], target: Interval, source: Interval): Candle[] {
  if (target === source) return candles;
  const groups = new Map<number, Candle[]>();
  for (const candle of candles) { const time = intervalStart(candle.time, target), group = groups.get(time); if (group) group.push(candle); else groups.set(time, [candle]); }
  return [...groups].flatMap(([time, bars]) => {
    const ordered = bars.toSorted((a, b) => a.time - b.time);
    if (ordered[0].time !== time || ordered.some((bar, index) => index > 0 && bar.time !== intervalEnd(ordered[index - 1].time, source))) return [];
    const last = ordered.at(-1)!;
    // Completed periods require complete source coverage; a current period may be unfinished.
    if (intervalEnd(time, target) <= Date.now() / 1000 && intervalEnd(last.time, source) !== intervalEnd(time, target)) return [];
    return [{ time, open: ordered[0].open, high: Math.max(...ordered.map(bar => bar.high)), low: Math.min(...ordered.map(bar => bar.low)), close: last.close, volume: ordered.reduce((sum, bar) => sum + bar.volume, 0) }];
  }).sort((a, b) => a.time - b.time);
}
