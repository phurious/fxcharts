import { intervalEnd, intervalStart, isInterval } from './timeframes';

export function candleCountdown(time: number, interval: string, nowMs = Date.now(), closeAt?: number): string | null {
  if (!isInterval(interval) || !Number.isFinite(time) || !Number.isFinite(nowMs) || closeAt !== undefined && !Number.isFinite(closeAt)) return null;
  const now = nowMs / 1000;
  if (time > now || intervalStart(time, interval) !== intervalStart(now, interval)) return null;
  const remaining = Math.ceil((closeAt ?? intervalEnd(time, interval)) - now);
  if (remaining <= 0) return null;
  const days = Math.floor(remaining / 86400), hours = Math.floor(remaining % 86400 / 3600);
  const minutes = Math.floor(remaining % 3600 / 60), seconds = remaining % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  const clock = (days || hours ? pad(hours) + ':' : '') + pad(minutes) + ':' + pad(seconds);
  return (days ? days + 'd ' : '') + clock;
}
