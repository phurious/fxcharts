import type { Candle } from './types';

export type Point = { time: number; value: number };
function validatePeriod(period: number) {
  if (!Number.isInteger(period) || period < 1) throw new Error('Period must be a positive integer');
}
export function sma(data: Point[], period: number): Point[] {
  validatePeriod(period);
  let sum = 0;
  return data.flatMap((point, index) => {
    sum += point.value;
    if (index >= period) sum -= data[index - period].value;
    return index >= period - 1 ? [{ time: point.time, value: sum / period }] : [];
  });
}
export function ema(data: Point[], period: number): Point[] {
  validatePeriod(period);
  if (data.length < period) return [];
  let value = data.slice(0, period).reduce((sum, p) => sum + p.value, 0) / period;
  const result = [{ time: data[period - 1].time, value }];
  const alpha = 2 / (period + 1);
  for (let i = period; i < data.length; i++) {
    value = data[i].value * alpha + value * (1 - alpha);
    result.push({ time: data[i].time, value });
  }
  return result;
}
export function closes(candles: Candle[]): Point[] { return candles.map(c => ({ time: c.time, value: c.close })); }
export function bollinger(data: Point[], period = 20, multiplier = 2) {
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw new Error('Deviation multiplier must be positive');
  const middle = sma(data, period);
  const deviation = middle.map((point, i) => {
    const variance = data.slice(i, i + period).reduce((sum, p) => sum + (p.value - point.value) ** 2, 0) / period;
    return Math.sqrt(variance) * multiplier;
  });
  return { middle, upper: middle.map((p, i) => ({ time: p.time, value: p.value + deviation[i] })), lower: middle.map((p, i) => ({ time: p.time, value: p.value - deviation[i] })) };
}
export function rsi(data: Point[], period = 14): Point[] {
  validatePeriod(period);
  if (data.length <= period) return [];
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = data[i].value - data[i - 1].value;
    gain += Math.max(0, change) / period; loss += Math.max(0, -change) / period;
  }
  const compute = () => loss === 0 ? gain === 0 ? 50 : 100 : 100 - 100 / (1 + gain / loss);
  const result = [{ time: data[period].time, value: compute() }];
  for (let i = period + 1; i < data.length; i++) {
    const change = data[i].value - data[i - 1].value;
    gain = (gain * (period - 1) + Math.max(0, change)) / period;
    loss = (loss * (period - 1) + Math.max(0, -change)) / period;
    result.push({ time: data[i].time, value: compute() });
  }
  return result;
}
export function macd(data: Point[], fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  validatePeriod(fastPeriod);
  validatePeriod(slowPeriod);
  validatePeriod(signalPeriod);
  if (fastPeriod >= slowPeriod) throw new Error('Fast period must be smaller than slow period');
  const fast = new Map(ema(data, fastPeriod).map(p => [p.time, p.value]));
  const line = ema(data, slowPeriod).map(p => ({ time: p.time, value: fast.get(p.time)! - p.value }));
  const signal = ema(line, signalPeriod);
  const signalByTime = new Map(signal.map(p => [p.time, p.value]));
  const histogram = line.filter(p => signalByTime.has(p.time)).map(p => ({ time: p.time, value: p.value - signalByTime.get(p.time)! }));
  return { line, signal, histogram };
}
