import type { Candle, Interval, Quote } from './types';
import { intervalMinutes, intervalStart, shiftInterval } from './timeframes';

// Explicit screenshot fixtures, not live ICE/NSE market data.
export const REFERENCE_TIME = Date.UTC(2026, 10, 20, 18, 14, 1);
export const TETHER_GOLD_REFERENCE_TIME = Date.UTC(2026, 11, 1, 13, 7, 39);
export const XAUT_REFERENCE_TIME = TETHER_GOLD_REFERENCE_TIME;
export const TETHER_GOLD_REFERENCE_START = Date.UTC(2026, 10, 28, 4, 30) / 1000;
export const TETHER_GOLD_REFERENCE_CROSSHAIR = { time: Date.UTC(2026, 10, 29, 13, 45) / 1000, price: 3627.31 };
export function referenceTimeForSymbol(symbol: string) {
  return symbol === 'XAUTUSD.P' || Object.hasOwn(TETHER_GOLD_WATCHLIST_QUOTES, symbol) ? TETHER_GOLD_REFERENCE_TIME : REFERENCE_TIME;
}
export const REFERENCE_FIVE_START = Date.UTC(2026, 10, 18, 12, 30) / 1000;
export const REFERENCE_START = Date.UTC(2026, 10, 20, 14, 45) / 1000;
export const REFERENCE_CROSSHAIR = { time: REFERENCE_START + 17 * 60, price: 3553.239 };
export const REFERENCE_WATCHLIST = ['NIFTY50', 'BANKNIFTY', 'SENSEX', 'CNXFIN', 'SPX', 'RELIANCE', 'AXISBANK', 'HDFCBANK', 'ICICIBANK', 'BAJFINANCE', 'NIFTY_FUT', 'BANK_FUT', 'RELIANCE_FUT'];
export const REFERENCE_QUOTES: Record<string, { price: number; change: number; percent: number }> = {
  XAUUSD: { price: 3520.135, change: -105.045, percent: -2.90 },
  'XAUTUSD.P': { price: 3663.77, change: 47.35, percent: 1.31 },
  NIFTY50: { price: 25800.60, change: 286.30, percent: 1.12 },
  BANKNIFTY: { price: 64635.20, change: 1572.20, percent: 2.49 },
  SENSEX: { price: 83919.71, change: 897.96, percent: 1.08 },
  CNXFIN: { price: 31322.65, change: 403.20, percent: 1.30 },
  SPX: { price: 7009.93, change: -165.90, percent: -2.31 },
  RELIANCE: { price: 1377.5, change: 1.9, percent: .14 },
  AXISBANK: { price: 1446.0, change: 65.2, percent: 4.72 },
  HDFCBANK: { price: 846.00, change: 24.20, percent: 2.94 },
  ICICIBANK: { price: 1640.0, change: 31.1, percent: 1.93 },
  BAJFINANCE: { price: 1122.0, change: 29.2, percent: 2.67 },
  NIFTY_FUT: { price: 25775.3, change: 242.3, percent: .95 },
  BANK_FUT: { price: 64556.6, change: 1477.0, percent: 2.34 },
  RELIANCE_FUT: { price: 1373.10, change: .10, percent: .01 },
};
export const TETHER_GOLD_WATCHLIST_QUOTES: Record<string, { price: number; change: number; percent: number }> = {
  NIFTY50: { price: 25893.25, change: -257.30, percent: -.98 },
  BANKNIFTY: { price: 64168.05, change: -619.10, percent: -.96 },
  SENSEX: { price: 84483.08, change: -537.94, percent: -.63 },
  CNXFIN: { price: 33293.75, change: -149.95, percent: -.45 },
  SPX: { price: 7344.73, change: 47.24, percent: .65 },
  RELIANCE: { price: 1369.1, change: -14.3, percent: -1.03 },
  AXISBANK: { price: 1410.4, change: 19.4, percent: 1.39 },
  HDFCBANK: { price: 868.05, change: -6.25, percent: -.71 },
  ICICIBANK: { price: 1646.0, change: -39.1, percent: -2.32 },
  BAJFINANCE: { price: 1086.0, change: -11.5, percent: -1.04 },
  NIFTY_FUT: { price: 26066.0, change: -69.2, percent: -.26 },
  BANK_FUT: { price: 64533.0, change: 138.6, percent: .22 },
};
// Turning points traced from the supplied Dec 1 screenshot. Intermediate bars
// are reconstructed sample data because the screenshot contains no OHLC feed.
const tetherGoldProfile = [
  [0, 3654], [3, 3653], [6, 3654], [9, 3648], [12, 3646],
  [16, 3647], [20, 3653], [24, 3651], [28, 3648], [30, 3644],
  [33.25, 3657.31], [36, 3660], [38, 3658], [40, 3667], [43, 3651],
  [43.75, 3693], [44.5, 3681], [45, 3665], [45.5, 3683], [46, 3661],
  [47, 3658], [48, 3666], [49, 3657], [50, 3669], [51, 3646],
  [54, 3646], [55.5, 3655], [57, 3637], [58.5, 3607], [59.25, 3634],
  [60, 3645], [60.5, 3623], [62, 3629], [64, 3621], [65.5, 3623],
  [67, 3627], [68, 3604], [69.5, 3588], [70.5, 3624], [72, 3639],
  [73, 3628], [74.5, 3642], [76, 3647], [77.5, 3653], [78.5, 3648],
  [79.5, 3663], [80.5, 3663.77],
];
function tetherGoldPrice(time: number) {
  const hour = (time - TETHER_GOLD_REFERENCE_START) / 3600;
  if (hour <= 0) return 3654 + Math.sin(hour * .5) * 2;
  if (hour >= 80.5) return 3663.77;
  const index = tetherGoldProfile.findIndex(point => point[0] >= hour);
  const start = tetherGoldProfile[index - 1], end = tetherGoldProfile[index];
  const fraction = (hour - start[0]) / (end[0] - start[0]);
  const price = start[1] + (end[1] - start[1]) * fraction;
  return price + Math.sin(hour * 11) * Math.sin(Math.PI * fraction) * 1.1;
}
function tetherGoldCandles(interval: Interval, count: number): Candle[] {
  const step = intervalMinutes(interval) * 60;
  const end = intervalStart(TETHER_GOLD_REFERENCE_TIME / 1000, interval);
  return Array.from({ length: count }, (_, index) => {
    const time = shiftInterval(end, interval, -(count - 1 - index));
    const open = tetherGoldPrice(time - step);
    const close = index === count - 1 ? 3663.77 : tetherGoldPrice(time);
    const samples = Array.from({ length: Math.min(240, intervalMinutes(interval)) + 1 }, (_, sample) => tetherGoldPrice(time - step + sample / Math.min(240, intervalMinutes(interval)) * step));
    const movement = Math.abs(close - open);
    const wick = .35 + Math.abs(Math.sin(time / 300)) * .75;
    const volume = (18000 + movement * 39000 + Math.abs(Math.sin(time / 1100)) * 10000) * intervalMinutes(interval);
    if (interval === '15' && time === TETHER_GOLD_REFERENCE_CROSSHAIR.time) return { time, open: 3654.57, high: 3658.20, low: 3653.97, close: 3657.31, volume: 936280 };
    return { time, open, close, high: Math.max(open, close, ...samples) + wick, low: Math.min(open, close, ...samples) - wick, volume: index === count - 1 && interval === '15' ? 2570000 : volume };
  });
}
const profile = [[0,3578],[5,3582],[10,3576],[15,3580],[17,3573.095],[20,3559],[25,3547],[30,3543],[38,3536],[42,3530],[45,3529],[50,3546],[55,3556],[58,3560],[62,3552],[67,3544],[72,3551],[76,3536],[80,3543],[85,3547],[91,3550],[95,3557],[100,3549],[104,3548],[110,3541],[115,3547],[123,3544.54]];
// Approximate hourly prices digitized from the latest screenshot. These are
// reconstructed sample candles, not an exchange's historical OHLC records.
const fiveProfile = [[0,3756.7],[1,3752],[2,3755],[3,3755.8],[4,3744],[5,3746.2],[6,3736.8],[7,3729.5],[8,3727.1],[9,3725.9],[10,3735.8],[11,3739.1],[12,3748.5],[13,3747.8],[14,3713],[15,3717.2],[16,3724.1],[17,3736.5],[18,3732.5],[19,3734.2],[20,3732.5],[21,3730.6],[22,3734.2],[23,3726.9],[24,3715.4],[25,3717.2],[26,3710.7],[27,3690.9],[28,3688.6],[29,3686.4],[30,3678],[31,3675.4],[32,3670],[33,3645.3],[34,3628.4],[35,3621.8],[36,3588.9],[37,3538.1],[38,3535.7],[39,3544.7],[40,3525.4],[41,3559.2],[42,3553.6],[43,3580],[44,3581.8],[45,3571.2],[46,3589.8],[47,3583.2],[48,3571.9],[49,3562.3],[50,3571],[51,3549],[52,3544.2],[53,3527.3],[53.6667,3520.195]];
function fivePrice(time: number) {
  const hour = (time - REFERENCE_FIVE_START) / 3600;
  if (hour < 0) return 3761 + Math.sin(hour) * 4;
  if (hour >= 53.6667) return 3520.195;
  const index = Math.max(1, fiveProfile.findIndex(p => p[0] >= hour)), a = fiveProfile[index - 1], b = fiveProfile[index];
  return a[1] + (b[1] - a[1]) * (hour - a[0]) / (b[0] - a[0]) + Math.sin(hour * 8) * 2.7 + Math.sin(hour * 23) * 1.3;
}
function goldPrice(time: number) {
  const minute = (time - REFERENCE_START) / 60;
  if (minute < 0) return 3578 + Math.sin(minute / 7) * 3;
  if (minute >= 123) return 3544.54;
  const upper = profile.findIndex(p => p[0] >= minute);
  const b = profile[Math.max(1, upper)], a = profile[Math.max(0, upper - 1)];
  return a[1] + (b[1] - a[1]) * (minute - a[0]) / (b[0] - a[0]) + Math.sin(minute * 1.7) * .7;
}
export function referenceCandles(symbol: string, base: number, interval: Interval, count: number): Candle[] {
  if (symbol === 'XAUTUSD.P') return tetherGoldCandles(interval, count);
  const step = intervalMinutes(interval) * 60, end = intervalStart(referenceTimeForSymbol(symbol) / 1000, interval);
  return Array.from({ length: count }, (_, index) => {
    const time = shiftInterval(end, interval, -(count - 1 - index));
    const phase = time / 3600;
    const value = (t: number) => symbol === 'XAUUSD' && interval === '5' ? fivePrice(t) : symbol === 'XAUUSD' && interval === '1' ? goldPrice(t) : base * (1 + Math.sin(t / 3600 / 16) * .012 + Math.sin(t / 3600 / 3.8) * .004 - Math.sin(end / 3600 / 16) * .012 - Math.sin(end / 3600 / 3.8) * .004);
    const open = value(time - step), close = index === count - 1 ? base : value(time);
    const spread = symbol === 'XAUUSD' ? .65 + Math.abs(Math.sin(phase * 3)) * 1.2 : base * (.001 + Math.abs(Math.sin(phase)) * .001);
    const candle = { time, open, high: Math.max(open, close) + spread, low: Math.min(open, close) - spread, close, volume: Math.max(1500, 4700 - ((time - REFERENCE_START) / 60) * 15 + Math.sin(phase * 49) * 330) };
    if (symbol === 'XAUUSD' && interval === '1' && time === REFERENCE_CROSSHAIR.time) return { time, open: 3575.481, high: 3576.355, low: 3571.610, close: 3573.095, volume: 4130 };
    if (symbol === 'XAUUSD' && interval === '5') {
      candle.volume = 3200 + Math.abs(Math.sin(phase * 19)) * 9000 + Math.abs(Math.sin(phase * 3)) * 4200;
      if (index === count - 1) return { time, open: 3526.161, high: 3526.280, low: 3519.300, close: 3520.195, volume: 12630 };
    }
    if (symbol === 'XAUUSD' && index === count - 1) return { time, open: interval === '1' ? base + .4 : candle.open, high: Math.max(candle.open, base + 1), low: Math.min(candle.open, base - 1), close: base, volume: 3124 };
    return candle;
  });
}
export function referenceQuote(symbol: string): Quote | null {
  const q = TETHER_GOLD_WATCHLIST_QUOTES[symbol] ?? REFERENCE_QUOTES[symbol];
  if (!q) return null;
  if (symbol === 'XAUTUSD.P') return { symbol, price: q.price, open: q.price - q.change, high: 3673.17, low: 3586.32, volume: 171300000, change: q.percent, bid: 3663.50, ask: 3663.54 };
  return { symbol, price: q.price, open: q.price - q.change, high: Math.max(q.price, q.price - q.change) * 1.003, low: q.price * .992, volume: symbol === 'XAUUSD' ? 0 : 100000, change: q.percent, ...(symbol === 'XAUUSD' ? { bid: 3520.195, ask: 3520.419 } : {}) };
}
