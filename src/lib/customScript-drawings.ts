import type { Candle, CustomScriptDrawingData, CustomScriptLabel, CustomScriptBox, CustomScriptLine, CustomScriptXLoc, CustomScriptTable } from './types';

export function customScriptDrawingTime(value: number | null, xloc: CustomScriptXLoc, times: number[], step: number) {
  if (value === null || !Number.isFinite(value) || !times.length) return null;
  if (xloc === 'bar_time') return value / 1000;
  const index = Math.floor(value), fraction = value - index;
  if (index < 0) return times[0] + value * step;
  if (index >= times.length - 1) return times[times.length - 1] + (value - times.length + 1) * step;
  return times[index] + fraction * (times[index + 1] - times[index]);
}

export function customScriptTimeLogical(time: number, times: number[], step: number) {
  if (!times.length) return null;
  let low = 0, high = times.length;
  while (low < high) { const mid = (low + high) >>> 1; if (times[mid] < time) low = mid + 1; else high = mid; }
  if (low === 0) return (time - times[0]) / step;
  if (low === times.length) return times.length - 1 + (time - times[times.length - 1]) / step;
  return low - 1 + (time - times[low - 1]) / (times[low] - times[low - 1]);
}

type Point = { x: number; y: number };
type Position = { key: string; paneTop: number; paneHeight: number; width: number };
export type ProjectedCustomScriptDrawing = Position & (
  { kind: 'label'; object: CustomScriptLabel; point: Point } |
  { kind: 'box'; object: CustomScriptBox; a: Point; b: Point } |
  { kind: 'line'; object: CustomScriptLine; a: Point; b: Point } |
  { kind: 'path'; object: { color: string; background: string; width: number; style: string; curved?: boolean; closed?: boolean; canvasFill?: boolean }; points: Point[]; gradient?: { top: number; bottom: number; topColor: string; bottomColor: string } } |
  { kind: 'table'; object: CustomScriptTable; point: Point }
);
export type CustomScriptProjection = { x: (value: number | null, xloc: CustomScriptXLoc) => number | null; y: (price: number) => number | null; candle: (value: number | null, xloc: CustomScriptXLoc) => Candle | undefined; paneTop: number; paneHeight: number; width: number };

export function projectCustomScriptDrawingData(data: CustomScriptDrawingData, instanceId: string, projection: (forceOverlay: boolean) => CustomScriptProjection | null): ProjectedCustomScriptDrawing[] {
  const output: ProjectedCustomScriptDrawing[] = [];
  const position = (p: CustomScriptProjection, kind: string, id: string): Position => ({ key: instanceId + '/' + kind + '/' + id, paneTop: p.paneTop, paneHeight: p.paneHeight, width: p.width });
  const point = (p: CustomScriptProjection, x: number | null, y: number | null, xloc: CustomScriptXLoc) => { const px = p.x(x, xloc), py = y === null ? null : p.y(y); return px === null || py === null || !Number.isFinite(px) || !Number.isFinite(py) ? null : { x: px, y: py }; };
  for (const object of data.labels) {
    const p = projection(object.forceOverlay); if (!p) continue;
    const bar = p.candle(object.x, object.xloc);
    const price = object.yloc === 'abovebar' ? bar?.high ?? null : object.yloc === 'belowbar' ? bar?.low ?? null : object.y;
    const at = point(p, object.x, price, object.xloc); if (!at) continue;
    if (object.yloc !== 'price') at.y += object.yloc === 'abovebar' ? -8 : 8;
    if (at.x < -400 || at.x > p.width + 400) continue;
    output.push({ ...position(p, 'label', object.id), kind: 'label', object, point: at });
  }
  for (const object of data.boxes) {
    const p = projection(object.forceOverlay); if (!p) continue;
    const a = point(p, object.left, object.top, object.xloc), b = point(p, object.right, object.bottom, object.xloc); if (!a || !b) continue;
    if (object.extend === 'left' || object.extend === 'both') a.x = 0;
    if (object.extend === 'right' || object.extend === 'both') b.x = p.width;
    output.push({ ...position(p, 'box', object.id), kind: 'box', object, a, b });
  }
  for (const object of data.lines) {
    const p = projection(object.forceOverlay); if (!p) continue;
    const a = point(p, object.x1, object.y1, object.xloc), b = point(p, object.x2, object.y2, object.xloc); if (!a || !b) continue;
    const dx = b.x - a.x, slope = dx === 0 ? 0 : (b.y - a.y) / dx, origin = { ...a };
    const left = a.x <= b.x ? a : b, right = a.x <= b.x ? b : a;
    if (dx !== 0 && (object.extend === 'left' || object.extend === 'both')) { left.x = 0; left.y = origin.y + slope * (left.x - origin.x); }
    if (dx !== 0 && (object.extend === 'right' || object.extend === 'both')) { right.x = p.width; right.y = origin.y + slope * (right.x - origin.x); }
    output.push({ ...position(p, 'line', object.id), kind: 'line', object, a, b });
  }
  for (const object of data.polylines ?? []) {
    const p = projection(object.forceOverlay); if (!p) continue;
    const points = object.points.map(at => point(p, at.x, at.y, object.xloc));
    if (points.length < 2 || points.some(at => at === null)) continue;
    output.push({ ...position(p, 'polyline', object.id), kind: 'path', object, points: points as Point[] });
  }
  for (const object of data.linefills ?? []) {
    const p = projection(object.forceOverlay); if (!p) continue;
    const lines = projectCustomScriptDrawingData({ barTimes: data.barTimes, labels: [], boxes: [], lines: [object.line1, object.line2] }, instanceId, () => p).filter(item => item.kind === 'line');
    if (lines.length !== 2) continue;
    output.push({ ...position(p, 'linefill', object.id), kind: 'path', object: { color: 'transparent', background: object.color, width: 0, style: 'solid', closed: true }, points: [lines[0].a, lines[0].b, lines[1].b, lines[1].a] });
  }
  // A table is pinned to its pane, independent of the chart's time/price range.
  for (const object of data.tables ?? []) {
    const p = projection(object.forceOverlay); if (!p) continue;
    output.push({ ...position(p, 'table', object.id), kind: 'table', object, point: { x: 0, y: 0 } });
  }
  return output;
}

export function customScriptDrawingPrices(data: CustomScriptDrawingData, forceOverlay: boolean, candles: Candle[]) {
  const prices: number[] = [], bars = new Map(candles.map(c => [c.time, c]));
  for (const label of data.labels.filter(o => o.forceOverlay === forceOverlay)) {
    if (label.yloc === 'price') { if (label.y !== null && label.x !== null) prices.push(label.y); }
    else { const time = customScriptDrawingTime(label.x, label.xloc, data.barTimes, 60), bar = time === null ? undefined : bars.get(time); if (bar) prices.push(label.yloc === 'abovebar' ? bar.high : bar.low); }
  }
  for (const box of data.boxes.filter(o => o.forceOverlay === forceOverlay)) if (box.left !== null && box.right !== null && box.top !== null && box.bottom !== null) prices.push(box.top, box.bottom);
  for (const line of data.lines.filter(o => o.forceOverlay === forceOverlay)) if (line.x1 !== null && line.x2 !== null && line.y1 !== null && line.y2 !== null) prices.push(line.y1, line.y2);
  for (const polyline of (data.polylines ?? []).filter(o => o.forceOverlay === forceOverlay)) for (const point of polyline.points) if (point.x !== null && point.y !== null) prices.push(point.y);
  for (const fill of (data.linefills ?? []).filter(o => o.forceOverlay === forceOverlay)) for (const line of [fill.line1, fill.line2]) if (line.y1 !== null && line.y2 !== null) prices.push(line.y1, line.y2);
  return prices.filter(Number.isFinite);
}
