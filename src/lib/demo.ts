import { INSTRUMENTS, instrument } from './instruments';
import { intervalMinutes, intervalStart, intervalEnd, shiftInterval } from './timeframes';
import { referenceCandles, referenceQuote } from './reference-market';
import type { Candle, Interval, Quote } from './types';

export function demoNow(): number { return process.env.MARKET_DEMO_TIME ? Number(process.env.MARKET_DEMO_TIME) : Date.now(); }
function noise(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return value - Math.floor(value);
}
export function demoCandles(symbol: string, interval: Interval, count = 500, now = demoNow()): Candle[] {
  const item = instrument(symbol);
  if (item.pair === null) return referenceCandles(symbol, referenceQuote(symbol)?.price ?? item.base, interval, count);
  const step = intervalMinutes(interval) * 60;
  const end = intervalStart(now / 1000, interval);
  const currentTime = Math.floor(now / 60000) * 60;
  const offset = INSTRUMENTS.findIndex(i => i.symbol === symbol) * 81;
  function price(time: number) {
    const t = time / 3600 + offset;
    return item.base * (1 + Math.sin(t / 36) * 0.032 + Math.sin(t / 9) * 0.012 + Math.sin(t / 2.8) * 0.004);
  }
  return Array.from({ length: count }, (_, i) => {
    const time = shiftInterval(end, interval, -(count - 1 - i));
    const open = price(time);
    const close = price(Math.min(intervalEnd(time, interval), currentTime));
    const spread = item.base * Math.min(0.007, 0.0012 * Math.sqrt(intervalMinutes(interval) / 60)) * (0.2 + noise(time + offset));
    return { time, open, close, high: Math.max(open, close) + spread, low: Math.min(open, close) - spread * 0.8, volume: (20 + noise(time + 7) * 110) * Math.sqrt(intervalMinutes(interval)) * (94280 / item.base) };
  });
}
export function demoQuotes(now = demoNow()): Quote[] {
  return INSTRUMENTS.map(item => {
    const snapshot = referenceQuote(item.symbol);
    if (snapshot) return snapshot;
    const candles = demoCandles(item.symbol, '60', 25, now);
    const last = candles.at(-1)!;
    const open = candles[0].open;
    return { symbol: item.symbol, price: last.close, open, high: Math.max(...candles.map(c => c.high)), low: Math.min(...candles.map(c => c.low)), volume: candles.reduce((s, c) => s + c.volume, 0), change: (last.close / open - 1) * 100 };
  });
}
