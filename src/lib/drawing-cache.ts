import { parseDrawings } from './drawings';
import type { Drawing, Interval } from './types';
import { randomId } from './uuid';

type SymbolDrawings = { drawings: Drawing[]; baseline: Drawing[] };
export type DrawingCache = {
  version: 1;
  symbols: Record<string, SymbolDrawings>;
  chart?: { symbol: string; interval: Interval };
};
type CacheStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const drawingCacheKey = (owner: string | null) =>
  'firstchartview-drawings-v1:' + (owner === null ? 'guest' : 'user:' + encodeURIComponent(owner));
export const cachedDrawings = (cache: DrawingCache, baseline = false) =>
  Object.values(cache.symbols).flatMap(entry => baseline ? entry.baseline : entry.drawings);

export function readDrawingCache(owner: string | null, storage?: CacheStorage): DrawingCache | null {
  try {
    const raw = (storage ?? localStorage).getItem(drawingCacheKey(owner));
    if (!raw || raw.length > 500000) return null;
    const value = JSON.parse(raw);
    if (value.version !== 1 || !value.symbols || typeof value.symbols !== 'object' || Array.isArray(value.symbols)) return null;
    const symbols: DrawingCache['symbols'] = Object.create(null);
    for (const [symbol, entry] of Object.entries(value.symbols) as [string, SymbolDrawings][]) {
      const drawings = parseDrawings(entry.drawings), baseline = parseDrawings(entry.baseline);
      if ([...drawings, ...baseline].some(d => d.symbol !== symbol)) return null;
      symbols[symbol] = { drawings, baseline };
    }
    const cache: DrawingCache = { version: 1, symbols };
    // Enforce the shared scene budget across symbols, including saved deletions.
    parseDrawings(cachedDrawings(cache));
    parseDrawings(cachedDrawings(cache, true));
    if (value.chart && typeof value.chart.symbol === 'string' && typeof value.chart.interval === 'string') cache.chart = value.chart;
    return cache;
  } catch { return null; }
}

export function cacheDrawings(owner: string | null, drawings: Drawing[], baseline: Drawing[], chart?: DrawingCache['chart'], storage?: CacheStorage): boolean {
  try {
    const symbols: DrawingCache['symbols'] = Object.create(null);
    for (const drawing of parseDrawings(drawings)) (symbols[drawing.symbol] ??= { drawings: [], baseline: [] }).drawings.push(drawing);
    for (const drawing of parseDrawings(baseline)) (symbols[drawing.symbol] ??= { drawings: [], baseline: [] }).baseline.push(drawing);
    (storage ?? localStorage).setItem(drawingCacheKey(owner), JSON.stringify({ version: 1, symbols, ...(chart ? { chart } : {}) }));
    return true;
  } catch { return false; }
}

export function clearDrawingCache(owner: string | null, storage?: CacheStorage) {
  try { (storage ?? localStorage).removeItem(drawingCacheKey(owner)); } catch { /* Optional browser storage. */ }
}

const same = (a: Drawing | undefined, b: Drawing | undefined) => JSON.stringify(a) === JSON.stringify(b);

/** Replay only local drawing changes; keep unrelated cloud drawings and edits. */
export function recoverDrawingCache(remote: Drawing[], cache: DrawingCache) {
  const baseline = new Map(cachedDrawings(cache, true).map(d => [d.id, d]));
  const draft = new Map(cachedDrawings(cache).map(d => [d.id, d]));
  const merged = new Map(parseDrawings(remote).map(d => [d.id, d]));
  let recovered = false, conflicts = false;
  for (const id of new Set([...baseline.keys(), ...draft.keys()])) {
    const before = baseline.get(id), after = draft.get(id), cloud = merged.get(id);
    if (same(before, after) || same(after, cloud)) continue;
    if (!after) {
      // A local deletion must not erase a newer edit made on another device.
      if (same(before, cloud)) { merged.delete(id); recovered = true; }
      else if (cloud) conflicts = true;
    } else if (!cloud || same(before, cloud)) {
      merged.set(id, after); recovered = true;
    } else {
      // Preserve both edits if the same drawing changed locally and remotely.
      const copy = { ...after, id: randomId() };
      merged.set(copy.id, copy); recovered = true; conflicts = true;
    }
  }
  return { drawings: parseDrawings([...merged.values()]), recovered, conflicts };
}
