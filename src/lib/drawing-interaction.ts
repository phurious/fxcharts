import type { Anchor, Drawing } from './types';
import type { Pixel } from './drawing-math';

export const MAX_STROKE_POINTS = 256;
export const MAX_PATH_POINTS = 64;

// Keep a drag immutable and allocate only its anchors, not images/tables/copied
// candle payloads on every pointer event.
export function translateDrawing(drawing: Drawing, start: Anchor, end: Anchor): Drawing {
  const epsilon = Math.max(Number.EPSILON, Math.min(...drawing.points.map(p => p.price)) * 1e-9);
  const delta = Math.max(end.price - start.price, epsilon - Math.min(...drawing.points.map(p => p.price)));
  return { ...drawing, points: drawing.points.map(p => ({ time: p.time + end.time - start.time, price: p.price + delta })) };
}
export function moveDrawingAnchor(drawing: Drawing, index: number, anchor: Anchor): Drawing {
  if (index < 0 || index >= drawing.points.length) return drawing;
  let price = anchor.price;
  if (drawing.type === 'long-position' || drawing.type === 'short-position') {
    const [entry, stop, target] = drawing.points.map(p => p.price);
    const tick = Math.max(Number.EPSILON, entry * 1e-9), long = drawing.type === 'long-position';
    if (index === 0) price = Math.max(Math.min(stop, target) + tick, Math.min(Math.max(stop, target) - tick, price));
    else if (index === 1) price = long ? Math.min(entry - tick, price) : Math.max(entry + tick, price);
    else price = long ? Math.max(entry + tick, price) : Math.min(entry - tick, price);
  }
  return { ...drawing, points: drawing.points.map((p, i) => i === index ? { ...anchor, price } : p) };
}
function distanceToSegmentSquared(p: Pixel, a: Pixel, b: Pixel) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2;
}
function simplifyIndexes(pixels: Pixel[], tolerance: number) {
  if (pixels.length <= 2) return pixels.map((_, i) => i);
  const keep = new Set([0, pixels.length - 1]), stack: [number, number][] = [[0, pixels.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!; let index = -1, distance = tolerance * tolerance;
    for (let i = first + 1; i < last; i++) { const d = distanceToSegmentSquared(pixels[i], pixels[first], pixels[last]); if (d > distance) { distance = d; index = i; } }
    if (index >= 0) { keep.add(index); stack.push([first, index], [index, last]); }
  }
  return [...keep].sort((a, b) => a - b);
}
// Simplify in screen pixels, preserving the ENTIRE stroke and its endpoints.
// The previous first-63-points-plus-last-point policy discarded later curves.
export function simplifyStroke(anchors: Anchor[], pixels: Pixel[], maxPoints = MAX_STROKE_POINTS): Anchor[] {
  if (!anchors.length || anchors.length !== pixels.length) return [];
  let tolerance = .45, indexes = simplifyIndexes(pixels, tolerance);
  while (indexes.length > maxPoints) { tolerance *= 1.5; indexes = simplifyIndexes(pixels, tolerance); }
  const result = indexes.map(i => ({ ...anchors[i] }));
  return result.length === 1 ? [result[0], { ...result[0] }] : result;
}
export function samePixels(a: Pixel[], b: Pixel[]) {
  return a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
}
