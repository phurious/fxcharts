import type { Anchor, Candle } from './types';

export function candlesInRange(candles: Candle[], start: number, end = Infinity) {
  return candles.filter(c => c.time >= Math.min(start, end) && c.time <= Math.max(start, end));
}
export function drawingCalculations(candles: Candle[]) {
  const cache = new Map<string, unknown>(), stats = { builds: 0 };
  function bounds(start: number, end = Infinity) {
    const lowTime = Math.min(start, end), highTime = Math.max(start, end);
    let left = 0, right = candles.length;
    while (left < right) { const mid = (left + right) >>> 1; if (candles[mid].time < lowTime) left = mid + 1; else right = mid; }
    const from = left; right = candles.length;
    while (left < right) { const mid = (left + right) >>> 1; if (candles[mid].time <= highTime) left = mid + 1; else right = mid; }
    return { from, to: left - 1 };
  }
  function remember<T>(key: string, calculate: () => T): T {
    if (cache.has(key)) return cache.get(key) as T;
    const result = calculate(); stats.builds++;
    if (cache.size >= 64) cache.delete(cache.keys().next().value!);
    cache.set(key, result); return result;
  }
  return {
    stats,
    vwap(start: number) { const range = bounds(start); return remember(`vwap:${range.from}`, () => range.from < candles.length ? anchoredVwap(candles, candles[range.from].time) : []); },
    regression(start: number, end: number) { const r = bounds(start, end); return remember(`reg:${r.from}:${r.to}`, () => r.to >= r.from ? regressionTrend(candles, candles[r.from].time, candles[r.to].time) : null); },
    profile(start: number, end: number, rows: number, area: number) { const r = bounds(start, end); return remember(`vp:${r.from}:${r.to}:${rows}:${area}`, () => r.to >= r.from ? volumeProfile(candles, candles[r.from].time, candles[r.to].time, rows, area) : null); },
  };
}
export function anchoredVwap(candles: Candle[], start: number) {
  let volume = 0, weighted = 0;
  return candlesInRange(candles, start).flatMap(c => {
    volume += c.volume; weighted += (c.high + c.low + c.close) / 3 * c.volume;
    return volume > 0 ? [{ time: c.time, price: weighted / volume }] : [];
  });
}
export function regressionTrend(candles: Candle[], start: number, end: number) {
  const bars = candlesInRange(candles, start, end), n = bars.length;
  if (n < 2) return null;
  const meanX = (n - 1) / 2, meanY = bars.reduce((sum, c) => sum + c.close, 0) / n;
  const varianceX = bars.reduce((sum, _, i) => sum + (i - meanX) ** 2, 0);
  const slope = bars.reduce((sum, c, i) => sum + (i - meanX) * (c.close - meanY), 0) / varianceX;
  const intercept = meanY - slope * meanX;
  const error = bars.reduce((sum, c, i) => sum + (c.close - intercept - slope * i) ** 2, 0);
  const total = bars.reduce((sum, c) => sum + (c.close - meanY) ** 2, 0);
  return { slope, intercept, deviation: Math.sqrt(error / n), r2: total === 0 ? 1 : 1 - error / total, points: bars.map((c, i) => ({ time: c.time, price: intercept + slope * i })) };
}

// With only OHLCV available, distribute each bar's volume uniformly through
// its high-low range. This conserves volume but is NOT a tick-trade profile.
export function volumeProfile(candles: Candle[], start: number, end: number, rows = 24, valueArea = .7) {
  const bars = candlesInRange(candles, start, end);
  if (!bars.length) return null;
  const low = Math.min(...bars.map(c => c.low)), high = Math.max(...bars.map(c => c.high));
  const step = (high - low || Math.max(low * .00001, .000001)) / rows;
  const bins = Array.from({ length: rows }, (_, i) => ({ low: low + step * i, high: low + step * (i + 1), volume: 0, up: 0, down: 0 }));
  for (const c of bars) {
    const allocations = bins.map(bin => c.high === c.low ? c.close >= bin.low && (c.close < bin.high || bin === bins.at(-1)) ? 1 : 0 : Math.max(0, Math.min(c.high, bin.high) - Math.max(c.low, bin.low)) / (c.high - c.low));
    const total = allocations.reduce((sum, weight) => sum + weight, 0);
    if (!total) continue;
    bins.forEach((bin, i) => { const volume = c.volume * allocations[i] / total; bin.volume += volume; if (c.close > c.open) bin.up += volume; else bin.down += volume; });
  }
  const total = bins.reduce((sum, b) => sum + b.volume, 0);
  if (!total) return null;
  const poc = bins.reduce((best, b, i) => b.volume > bins[best].volume ? i : best, 0);
  let lower = poc, upper = poc, area = bins[poc].volume;
  while (area < total * valueArea && (lower > 0 || upper < rows - 1)) {
    if (upper < rows - 1 && (lower === 0 || bins[upper + 1].volume >= bins[lower - 1].volume)) area += bins[++upper].volume;
    else area += bins[--lower].volume;
  }
  return { bins, total, poc, pocPrice: (bins[poc].low + bins[poc].high) / 2, valueLow: bins[lower].low, valueHigh: bins[upper].high, lower, upper, start: bars[0].time, end: bars.at(-1)!.time };
}
export function legRatios(points: Anchor[]) {
  const changes = points.slice(1).map((p, i) => Math.abs(p.price - points[i].price));
  return changes.slice(1).map((value, i) => changes[i] > 0 ? value / changes[i] : null);
}
export function pitchforkAnchors(points: Anchor[], variant: 'pitchfork' | 'schiff-pitchfork' | 'modified-schiff-pitchfork' | 'inside-pitchfork') {
  const [a, b, c] = points, mid = { time: (b.time + c.time) / 2, price: (b.price + c.price) / 2 };
  // Classical Schiff shifts price only; Modified Schiff shifts time and price.
  const origin = variant === 'schiff-pitchfork' ? { time: a.time, price: (a.price + b.price) / 2 } : variant === 'modified-schiff-pitchfork' ? { time: (a.time + b.time) / 2, price: (a.price + b.price) / 2 } : a;
  const destination = variant === 'inside-pitchfork' ? { time: (a.time + mid.time) / 2, price: mid.price } : mid;
  return { origin, destination, boundaries: [b, c] };
}
export function copiedBars(samples: Candle[], destination: Anchor) {
  if (!samples.length) return [];
  const first = samples[0];
  const shift = destination.price - first.open;
  return samples.map(c => ({ time: destination.time + c.time - first.time, open: c.open + shift, high: c.high + shift, low: c.low + shift, close: c.close + shift, volume: c.volume }));
}
export function ghostBars(points: Anchor[], interval: number): Candle[] {
  if (points.length < 3) return [];
  const [a, b, c] = points, firstSpan = Math.abs(b.time - a.time), secondSpan = Math.abs(c.time - b.time);
  const total = Math.min(63, Math.max(2, Math.round((firstSpan + secondSpan) / (interval * 60))));
  const firstCount = Math.min(total - 1, Math.max(1, Math.round(total * firstSpan / (firstSpan + secondSpan || 1))));
  const samples = [a];
  for (const [start, end, count] of [[a, b, firstCount], [b, c, total - firstCount]] as const) for (let i = 1; i <= count; i++) samples.push({ time: start.time + (end.time - start.time) * i / count, price: start.price + (end.price - start.price) * i / count });
  return samples.map((p, i) => { const open = i ? samples[i - 1].price : p.price; return { time: p.time, open, close: p.price, high: Math.max(open, p.price), low: Math.min(open, p.price), volume: 0 }; });
}
export type Pixel = { x: number; y: number };
export function cursorRectangle(a: Pixel, direction: Pixel, end: Pixel) {
  const dx = direction.x - a.x, dy = direction.y - a.y, length = dx * dx + dy * dy;
  const t = length ? ((end.x - a.x) * dx + (end.y - a.y) * dy) / length : 0;
  const edge = length ? { x: a.x + dx * t, y: a.y + dy * t } : { x: end.x, y: a.y };
  const opposite = { x: a.x + end.x - edge.x, y: a.y + end.y - edge.y };
  return [a, edge, end, opposite];
}
export function lineThrough(a: Pixel, b: Pixel, width: number, height: number, ray = false): [Pixel, Pixel] | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) + Math.abs(dy) < .00001) return null;
  let from = ray ? 0 : -Infinity, to = Infinity;
  for (const [p, q] of [[-dx, a.x], [dx, width - a.x], [-dy, a.y], [dy, height - a.y]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const ratio = q / p;
    if (p < 0) from = Math.max(from, ratio); else to = Math.min(to, ratio);
  }
  return from <= to ? [{ x: a.x + from * dx, y: a.y + from * dy }, { x: a.x + to * dx, y: a.y + to * dy }] : null;
}
export function arcThrough(a: Pixel, b: Pixel, c: Pixel) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < .0001) return `M${a.x},${a.y}L${b.x},${b.y}`;
  const aa = a.x * a.x + a.y * a.y, bb = b.x * b.x + b.y * b.y, cc = c.x * c.x + c.y * c.y;
  const center = { x: (aa * (b.y - c.y) + bb * (c.y - a.y) + cc * (a.y - b.y)) / d, y: (aa * (c.x - b.x) + bb * (a.x - c.x) + cc * (b.x - a.x)) / d };
  const radius = Math.hypot(a.x - center.x, a.y - center.y);
  const angle = (p: Pixel) => (Math.atan2(p.y - center.y, p.x - center.x) + 2 * Math.PI) % (2 * Math.PI);
  const delta = (x: number, y: number) => (y - x + 2 * Math.PI) % (2 * Math.PI);
  const sweep = delta(angle(a), angle(c)) <= delta(angle(a), angle(b));
  const span = sweep ? delta(angle(a), angle(b)) : delta(angle(b), angle(a));
  return `M${a.x},${a.y}A${radius},${radius} 0 ${span > Math.PI ? 1 : 0},${sweep ? 1 : 0} ${b.x},${b.y}`;
}
