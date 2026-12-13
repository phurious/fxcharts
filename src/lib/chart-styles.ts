import type { Candle, ChartType } from './types';
export const PRICE_CHART_TYPES: ChartType[] = ['renko', 'line-break', 'kagi', 'point-figure', 'range'];
export const PROFILE_CHART_TYPES: ChartType[] = ['volume-footprint', 'tpo', 'session-volume-profile'];
export const SUPPORTED_CHART_TYPES: ChartType[] = ['bars', 'candles', 'hollow-candles', 'volume-candles', 'line', 'line-markers', 'step-line', 'area', 'hlc-area', 'baseline', 'columns', 'high-low', 'heikin-ashi', ...PRICE_CHART_TYPES, ...PROFILE_CHART_TYPES, 'ticks'];
export const CHART_TYPE_CHOICES = [
  { value: 'bars', label: 'Bars', group: 'ohlc' }, { value: 'candles', label: 'Candles', group: 'ohlc' }, { value: 'hollow-candles', label: 'Hollow candles', group: 'ohlc' }, { value: 'volume-candles', label: 'Volume candles', group: 'ohlc' },
  { value: 'line', label: 'Line', group: 'lines' }, { value: 'line-markers', label: 'Line with markers', group: 'lines' }, { value: 'step-line', label: 'Step line', group: 'lines' },
  { value: 'area', label: 'Area', group: 'areas' }, { value: 'hlc-area', label: 'HLC area', group: 'areas' }, { value: 'baseline', label: 'Baseline', group: 'areas' },
  { value: 'columns', label: 'Columns', group: 'columns' }, { value: 'high-low', label: 'High-low', group: 'columns' },
  { value: 'volume-footprint', label: 'Volume footprint', group: 'profiles' },
  { value: 'tpo', label: 'Time price opportunity', group: 'profiles' },
  { value: 'session-volume-profile', label: 'Session volume profile', group: 'profiles' },
  { value: 'ticks', label: 'Tick tape', group: 'ticks' },
];
export const TICK_CHART_TYPES: ChartType[] = ['ticks'];
export const CHART_TYPE_CHOICES_TAIL = [
  { value: 'heikin-ashi', label: 'Heikin Ashi', group: 'transformed' },
  ...[{ value: 'renko', label: 'Renko' }, { value: 'line-break', label: 'Line break' }, { value: 'kagi', label: 'Kagi' }, { value: 'point-figure', label: 'Point & figure' }, { value: 'range', label: 'Range' }].map(item => ({ ...item, group: 'transformed' })),
];
export function heikinAshi(candles: Candle[]): Candle[] {
  const result: Candle[] = [];
  for (const candle of candles) {
    const previous = result.at(-1), close = (candle.open + candle.high + candle.low + candle.close) / 4, open = previous ? (previous.open + previous.close) / 2 : (candle.open + candle.close) / 2;
    result.push({ ...candle, open, close, high: Math.max(candle.high, open, close), low: Math.min(candle.low, open, close) });
  }
  return result;
}
export function candleDisplayData(candles: Candle[], type: ChartType): Candle[] {
  if (type === 'heikin-ashi') return heikinAshi(candles);
  if (type !== 'hollow-candles') return candles;
  return candles.map((candle, index) => { const color = candle.close >= (candles[index - 1]?.close ?? candle.open) ? '#089981' : '#f23645'; return { ...candle, color: candle.close >= candle.open ? '#ffffff' : color, borderColor: color, wickColor: color }; });
}
