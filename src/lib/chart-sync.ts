import type { Candle } from './types';

export function candleAtTime(candles: Candle[], time: number): Candle | null {
  const last = candles.at(-1), step = candles.length > 1 ? last!.time - candles[candles.length - 2].time : 1;
  if (!Number.isFinite(time) || !last || time < candles[0].time || time >= last.time + step) return null;
  let lo = 0, hi = candles.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (candles[mid].time <= time) lo = mid + 1; else hi = mid; }
  return candles[lo - 1] ?? null;
}
// Runtime-only crosshair state is never persisted as part of a user's layout.
export class CrosshairSync {
  private handlers = new Map<string, (time: number | null) => void>();
  private enabled = true;
  private broadcasting = false;
  private current: { source: string; time: number | null } | null = null;
  subscribe(id: string, handler: (time: number | null) => void) {
    this.handlers.set(id, handler);
    if (this.enabled && this.current && this.current.source !== id) handler(this.current.time);
    return () => { if (this.handlers.get(id) === handler) this.handlers.delete(id); };
  }
  publish(source: string, time: number | null) {
    if (this.broadcasting || (time !== null && !Number.isFinite(time))) return;
    if (this.current?.time === time) return;
    this.current = { source, time };
    if (!this.enabled) return;
    this.broadcasting = true;
    try { for (const [id, handler] of this.handlers) if (id !== source) handler(time); }
    finally { this.broadcasting = false; }
  }
  clear() {
    this.current = null;
    this.broadcasting = true;
    try { for (const handler of this.handlers.values()) handler(null); }
    finally { this.broadcasting = false; }
  }
  setEnabled(value: boolean) {
    if (value !== this.enabled) { this.clear(); this.enabled = value; }
  }
}
