export type ChartTimezone = 'UTC' | 'Asia/Kolkata';

// Lightweight Charts chooses tick boundaries in UTC. Shift only its display
// timestamps; market data, drawing anchors and linked cursors stay in UTC.
export function chartTimestamp(time: number, timezone: ChartTimezone = 'UTC') {
  return time + (timezone === 'Asia/Kolkata' ? 19800 : 0);
}
export function marketTimestamp(time: number, timezone: ChartTimezone = 'UTC') {
  return time - (timezone === 'Asia/Kolkata' ? 19800 : 0);
}

export function chartTime(time: number, timezone: 'UTC' | 'Asia/Kolkata', date = false, seconds = false) {
  const options: Intl.DateTimeFormatOptions = {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    hour12: false,
    ...(date ? { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' } : {}),
  };
  const parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(new Date(time * 1000));
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  const clock = seconds ? `${part('hour')}:${part('minute')}:${part('second')}` : `${part('hour')}:${part('minute')}`;
  return date ? `${part('weekday')} ${part('day')} ${part('month')} '${part('year')}  ${clock}` : clock;
}
