import type { Candle, Interval } from './types';

export const SECONDS_INTERVALS: { value: Interval; label: string }[] = [
  { value: '1S', label: '1s' },
  { value: '5S', label: '5s' },
  { value: '10S', label: '10s' },
  { value: '15S', label: '15s' },
  { value: '30S', label: '30s' },
];

export const INTERVALS: { value: Interval; label: string }[] = [
  { value: '1', label: '1m' }, { value: '2', label: '2m' }, { value: '3', label: '3m' }, { value: '5', label: '5m' }, { value: '10', label: '10m' }, { value: '15', label: '15m' }, { value: '30', label: '30m' }, { value: '45', label: '45m' },
  { value: '60', label: '1h' }, { value: '120', label: '2h' }, { value: '180', label: '3h' }, { value: '240', label: '4h' },
  { value: '1440', label: 'D' }, { value: '10080', label: 'W' }, { value: '1M', label: 'M' }, { value: '3M', label: '3M' }, { value: '6M', label: '6M' },
];

export const isCalendarInterval = (interval: string) => interval.endsWith('M');
export const secondsProviders = new Set(['backtest', 'oanda']);
export const isSecondsInterval = (interval: string, _provider?: string) => /^[1-9]\d{0,2}S$/.test(interval);

export function isInterval(value: unknown): value is Interval {
  if (typeof value !== 'string') return false;
  if (/^(?:[1-9]|1[0-2])M$/.test(value)) return true;
  if (/^(?:[1-9]|[1-5]\d)S$/.test(value)) return true;
  if (!/^[1-9]\d{0,5}$/.test(value)) return false;
  const minutes = Number(value);
  return minutes <= 1440 || (minutes <= 525600 && minutes % 1440 === 0);
}

export function parseIntervalInput(input: string): Interval | null {
  const text = input.trim(), match = /^([0-9]*)([sSmMhHdDwW]?)$/.exec(text);
  if (!match || !text) return null;
  const amount = Number(match[1] || 1), unit = match[2];
  if (!Number.isSafeInteger(amount) || amount < 1) return null;
  if (unit === 's' || unit === 'S') {
    const value = `${amount}S`;
    return isInterval(value) ? value : null;
  }
  const multipliers: Record<string, number> = { h: 60, d: 1440, w: 10080 };
  const value = unit === 'M' ? String(amount) + 'M' : String(amount * (multipliers[unit.toLowerCase()] ?? 1));
  return isInterval(value) ? value : null;
}

export const intervalSeconds = (interval: string): number =>
  isCalendarInterval(interval)
    ? Number(interval.slice(0, -1)) * 43200 * 60
    : isSecondsInterval(interval)
      ? Number(interval.slice(0, -1))
      : Number(interval) * 60;

export const intervalMinutes = (interval: string): number => intervalSeconds(interval) / 60;

export function intervalLabel(interval: Interval, seconds = false) {
  if (isCalendarInterval(interval)) return interval === '1M' ? 'M' : interval;
  if (isSecondsInterval(interval)) return Number(interval.slice(0, -1)) + 's';
  if (seconds) return Number(interval) + 's';
  const minutes = Number(interval);
  return minutes < 60 || minutes % 60 ? minutes + 'm' : minutes < 1440 ? minutes / 60 + 'h' : minutes % 10080 === 0 ? (minutes === 10080 ? 'W' : minutes / 10080 + 'W') : minutes === 1440 ? 'D' : minutes / 1440 + 'D';
}

export function intervalDescription(interval: Interval, seconds = false) {
  const isSec = isSecondsInterval(interval) || seconds;
  const amount = isSecondsInterval(interval) ? Number(interval.slice(0, -1)) : seconds ? Number(interval) : isCalendarInterval(interval) ? Number(interval.slice(0, -1)) : intervalMinutes(interval) >= 10080 && intervalMinutes(interval) % 10080 === 0 ? intervalMinutes(interval) / 10080 : intervalMinutes(interval) >= 1440 && intervalMinutes(interval) % 1440 === 0 ? intervalMinutes(interval) / 1440 : intervalMinutes(interval) >= 60 && intervalMinutes(interval) % 60 === 0 ? intervalMinutes(interval) / 60 : intervalMinutes(interval);
  const unit = isSec ? 'second' : isCalendarInterval(interval) ? 'month' : intervalMinutes(interval) >= 10080 && intervalMinutes(interval) % 10080 === 0 ? 'week' : intervalMinutes(interval) >= 1440 && intervalMinutes(interval) % 1440 === 0 ? 'day' : intervalMinutes(interval) >= 60 && intervalMinutes(interval) % 60 === 0 ? 'hour' : 'minute';
  return amount + ' ' + unit + (amount === 1 ? '' : 's');
}

export function intervalStart(time: number, interval: Interval): number {
  if (isCalendarInterval(interval)) {
    const months = Number(interval.slice(0, -1)), date = new Date(time * 1000), absolute = date.getUTCFullYear() * 12 + date.getUTCMonth(), bucket = Math.floor(absolute / months) * months;
    return Date.UTC(Math.floor(bucket / 12), bucket % 12, 1) / 1000;
  }
  const step = intervalSeconds(interval), offset = step >= 604800 && step % 604800 === 0 ? 345600 : 0;
  return Math.floor((time - offset) / step) * step + offset;
}

export function shiftInterval(time: number, interval: Interval, count: number) {
  if (!isCalendarInterval(interval)) return time + count * intervalSeconds(interval);
  const date = new Date(time * 1000);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count * Number(interval.slice(0, -1)), 1) / 1000;
}

export const intervalEnd = (time: number, interval: Interval) => shiftInterval(intervalStart(time, interval), interval, 1);

const SECONDS_FRAMES: Record<string, Interval[]> = {
  backtest: ['1S', '5S', '15S', '30S'],
  oanda: ['5S', '10S', '15S', '30S'],
};

export function intervalChoices(selected: Interval, custom: Interval[] = [], favorites: Interval[] = [], provider?: string) {
  const seconds = provider ? SECONDS_FRAMES[provider] : undefined;
  const group = (value: Interval) => isSecondsInterval(value) ? -1 : intervalMinutes(value) >= 1440 ? 2 : intervalMinutes(value) % 60 === 0 ? 1 : 0;
  const favorite = (value: Interval) => favorites.includes(value) ? 0 : 1;
  const all = [...new Set([...(seconds ?? []), ...INTERVALS.map(item => item.value), ...custom.filter(isInterval), selected])];
  return all
    .sort((a, b) => favorite(a) - favorite(b) || group(a) - group(b) || intervalSeconds(a) - intervalSeconds(b))
    .map(value => ({ value, label: intervalLabel(value) }));
}

export function timeframeCode(interval: Interval) {
  if (isCalendarInterval(interval)) return interval;
  if (isSecondsInterval(interval)) return Number(interval.slice(0, -1)) + 's';
  const minutes = Number(interval);
  return minutes % 10080 === 0 ? minutes / 10080 + 'w' : minutes % 1440 === 0 ? minutes / 1440 + 'd' : minutes % 60 === 0 ? minutes / 60 + 'h' : minutes + 'm';
}

export function sourceInterval(timeframes: Record<string, unknown> | undefined, requested: Interval, _seconds = false): Interval | null {
  if (!timeframes) return null;
  const available = (code: string) => Object.hasOwn(timeframes, code) && timeframes[code] !== undefined && timeframes[code] !== null;
  if (available(timeframeCode(requested))) return requested;
  if (isSecondsInterval(requested)) {
    const targetSec = intervalSeconds(requested);
    const secCandidates: Interval[] = ['30S', '15S', '10S', '5S', '1S'];
    return secCandidates.find(value => available(timeframeCode(value)) && targetSec > intervalSeconds(value) && targetSec % intervalSeconds(value) === 0) ?? null;
  }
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
