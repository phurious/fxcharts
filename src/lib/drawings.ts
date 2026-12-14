import { INSTRUMENTS, isSupportedSymbol } from './instruments';
import type { Anchor, Candle, Drawing, DrawingStyle, DrawingType, Tool } from './types';
import { DRAWING_CATALOG } from './drawing-catalog';
import { MAX_PATH_POINTS, MAX_STROKE_POINTS } from './drawing-interaction';
import { randomId } from './uuid';

export const DRAWING_SPECS = DRAWING_CATALOG;
export function defaultDrawingLevels(type: DrawingType) {
  if (type === 'fib-extension') return [0, .618, 1, 1.618, 2.618];
  if (type === 'fib-timezone') return [0, 1, 2, 3, 5, 8, 13, 21];
  if (type === 'fib-time') return [.618, 1, 1.382, 1.618, 2.618];
  if (type.startsWith('gann-')) return [0, .25, .5, .75, 1];
  return [0, .236, .382, .5, .618, .786, 1];
}
export function toolHint(tool: Tool) {
  return tool === 'cursor' ? '' : tool === 'zoom-select' ? 'Drag a box to zoom; Escape cancels' : tool === 'ruler' ? 'Click two endpoints; measurement is temporary' : DRAWING_SPECS[tool].hint;
}
export function positionMetrics(type: 'long-position' | 'short-position', points: Anchor[]) {
  if (points.length !== 3) throw new Error('Position tools need entry, stop and target');
  const [entry, stop, target] = points.map(p => p.price);
  if (!points.every(p => Number.isFinite(p.price) && p.price > 0) || (type === 'long-position' ? !(stop < entry && target > entry) : !(stop > entry && target < entry))) throw new Error(type === 'long-position' ? 'Long position: stop must be below entry and target above entry' : 'Short position: stop must be above entry and target below entry');
  const risk = Math.abs(entry - stop), reward = Math.abs(target - entry);
  return { entry, stop, target, risk, reward, ratio: reward / risk };
}
export function parseDrawingStyle(value: unknown): DrawingStyle {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid drawing style');
  const v = value as DrawingStyle, clean: DrawingStyle = {};
  if (v.color !== undefined) { if (!/^#[0-9a-f]{6}$/i.test(v.color)) throw new Error('Invalid drawing color'); clean.color = v.color; }
  if (v.lineWidth !== undefined) { if (!Number.isFinite(v.lineWidth) || v.lineWidth < 1 || v.lineWidth > 12) throw new Error('Line width must be 1–12'); clean.lineWidth = v.lineWidth; }
  if (v.fontSize !== undefined) { if (!Number.isFinite(v.fontSize) || v.fontSize < 10 || v.fontSize > 32) throw new Error('Font size must be 10–32'); clean.fontSize = v.fontSize; }
  if (v.fillOpacity !== undefined) { if (!Number.isFinite(v.fillOpacity) || v.fillOpacity < 0 || v.fillOpacity > 1) throw new Error('Invalid fill opacity'); clean.fillOpacity = v.fillOpacity; }
  if (v.lineStyle !== undefined) { if (!['solid', 'dashed', 'dotted'].includes(v.lineStyle)) throw new Error('Invalid line style'); clean.lineStyle = v.lineStyle; }
  if (v.icon !== undefined) { if (!['star', 'check', 'flag', 'smile'].includes(v.icon)) throw new Error('Invalid icon'); clean.icon = v.icon; }
  if (v.emoji !== undefined) { if (typeof v.emoji !== 'string' || v.emoji.length > 16 || !/^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]*)$/u.test(v.emoji) || [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(v.emoji)].length !== 1) throw new Error('Invalid emoji annotation'); clean.emoji = v.emoji; }
  if (v.fibLevels !== undefined) { if (!Array.isArray(v.fibLevels) || !v.fibLevels.length || v.fibLevels.length > 16 || new Set(v.fibLevels).size !== v.fibLevels.length || v.fibLevels.some(level => !Number.isFinite(level) || level < -4 || level > 144)) throw new Error('Levels must be unique values between -4 and 144'); clean.fibLevels = [...v.fibLevels]; }
  for (const [key, min, max, integer] of [['gannScale', .000001, 1000000, false], ['profileRows', 4, 80, true], ['valueArea', .1, 1, false], ['cycles', 1, 30, true]] as const) {
    if (v[key] !== undefined) { if (!Number.isFinite(v[key]) || v[key]! < min || v[key]! > max || integer && !Number.isInteger(v[key])) throw new Error(`Invalid ${key}`); clean[key] = v[key]; }
  }
  return clean;
}
export function parseDrawings(input: unknown): Drawing[] {
  if (!Array.isArray(input) || input.length > 200) throw new Error('Maximum 200 drawings');
  if (new TextEncoder().encode(JSON.stringify(input)).length > 200000) throw new Error('Drawings exceed the shared 200KB drawing budget; reduce image sizes or export some drawings');
  const ids = new Set<string>(); let points = 0;
  return input.map(value => {
    const d = value as Drawing;
    if (!d || typeof d.id !== 'string' || !d.id || d.id.length > 100 || ids.has(d.id) || !Object.hasOwn(DRAWING_SPECS, d.type) || !isSupportedSymbol(d.symbol) || typeof d.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(d.color) || !Array.isArray(d.points)) throw new Error('Invalid drawing');
    ids.add(d.id);
    const required = DRAWING_SPECS[d.type].points;
    const maximum = DRAWING_SPECS[d.type].placement === 'stroke' ? MAX_STROKE_POINTS : MAX_PATH_POINTS;
    if (required ? d.points.length !== required : d.points.length < 2 || d.points.length > maximum) throw new Error('Invalid drawing anchor count');
    if (d.points.some(p => !p || !Number.isFinite(p.time) || !Number.isFinite(new Date(p.time * 1000).getTime()) || !Number.isFinite(p.price) || p.price <= 0)) throw new Error('Invalid drawing anchors');
    points += d.points.length; if (points > 1000) throw new Error('Maximum 1000 drawing anchors');
    if (d.text !== undefined && (typeof d.text !== 'string' || d.text.length > 500) || DRAWING_SPECS[d.type].text && typeof d.text !== 'string') throw new Error('Text annotations must have at most 500 characters');
    if (d.locked !== undefined && typeof d.locked !== 'boolean' || d.hidden !== undefined && typeof d.hidden !== 'boolean') throw new Error('Invalid drawing visibility/lock');
    if (d.type === 'long-position' || d.type === 'short-position') positionMetrics(d.type, d.points);
    const payload: Partial<Drawing> = {};
    if (d.geometryVersion !== undefined) { if (d.geometryVersion !== 1 && d.geometryVersion !== 2) throw new Error('Invalid drawing geometry version'); payload.geometryVersion = d.geometryVersion; }
    for (const key of ['chartId', 'layoutId'] as const) if (d[key] !== undefined) { if (typeof d[key] !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(d[key]!)) throw new Error('Invalid drawing scope'); payload[key] = d[key]; }
    if (d.cells !== undefined) { if (d.type !== 'table' || !Array.isArray(d.cells) || !d.cells.length || d.cells.length > 8 || !Array.isArray(d.cells[0]) || !d.cells[0].length || d.cells[0].length > 8 || d.cells.some(row => !Array.isArray(row) || row.length !== d.cells![0].length || row.some(cell => typeof cell !== 'string' || cell.length > 200))) throw new Error('Tables need 1–8 rows and columns, maximum 200 characters per cell'); payload.cells = d.cells.map(row => [...row]); }
    if (d.image !== undefined) { if (d.type !== 'image' || typeof d.image !== 'string' || d.image.length > 180000 || !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(d.image)) throw new Error('Use a PNG, JPEG or WebP image under 130KB'); payload.image = d.image; }
    if (d.url !== undefined) { if (d.type !== 'linked-post' || typeof d.url !== 'string' || !validPostUrl(d.url)) throw new Error('Use an HTTPS X/Twitter post URL'); payload.url = d.url; }
    if (d.samples !== undefined) {
      if (d.type !== 'bars-pattern' || !Array.isArray(d.samples) || !d.samples.length || d.samples.length > 128 || d.samples.some((c, i) => !c || ![c.time, c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite) || c.low <= 0 || c.high < Math.max(c.open, c.close, c.low) || c.low > Math.min(c.open, c.close) || c.volume < 0 || i > 0 && c.time <= d.samples![i - 1].time)) throw new Error('Invalid copied candle range (maximum 128 bars)');
      payload.samples = d.samples.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
    }
    return { id: d.id, type: d.type, symbol: d.symbol, color: d.color, points: d.points.map(p => ({ time: p.time, price: p.price })), ...(d.text !== undefined ? { text: d.text } : {}), ...(d.style !== undefined ? { style: parseDrawingStyle(d.style) } : {}), ...(d.locked !== undefined ? { locked: d.locked } : {}), ...(d.hidden !== undefined ? { hidden: d.hidden } : {}), ...payload };
  });
}
export function newDrawing(type: DrawingType, points: Anchor[], symbol: string, defaults: DrawingStyle = {}): Drawing {
  const style = parseDrawingStyle(defaults);
  const color = style.color ?? (['measure', 'price-range', 'date-range'].includes(type) && points.length === 2 ? points[1].price < points[0].price ? '#f23645' : '#049981' : '#2962ff');
  const drawing: Drawing = { id: randomId(), type, points: points.map(p => ({ ...p })), symbol, color, geometryVersion: 2, ...(Object.keys(style).length ? { style } : {}), ...(DRAWING_SPECS[type].text ? { text: DRAWING_SPECS[type].name } : {}), ...(type === 'table' ? { cells: [['Setup', 'Value'], ['Entry', ''], ['Target', '']] } : {}) };
  return parseDrawings([drawing])[0];
}
export function validPostUrl(value: string) {
  try { const url = new URL(value); return value.length <= 1000 && url.protocol === 'https:' && !url.username && !url.password && !url.port && /^(www\.)?(x\.com|twitter\.com)$/.test(url.hostname) && /^\/[^/]+\/status\/\d+\/?$/.test(url.pathname); } catch { return false; }
}
export function drawingVisible(drawing: Drawing, context: { symbol: string; chartId?: string; layoutId?: string; positionsHidden?: boolean; drawingsHidden?: boolean }) {
  return !context.drawingsHidden && !drawing.hidden && drawing.symbol === context.symbol && (!drawing.chartId || drawing.chartId === context.chartId && (drawing.layoutId ?? 'unnamed') === (context.layoutId ?? 'unnamed')) && !(context.positionsHidden && ['long-position', 'short-position'].includes(drawing.type));
}
export function snapPrice(price: number, candle: Candle | null, mode: 'off' | 'weak' | 'strong', distance: (value: number) => number) {
  if (mode === 'off' || !candle) return price;
  const nearest = [candle.open, candle.high, candle.low, candle.close].sort((a, b) => distance(a) - distance(b))[0];
  return mode === 'strong' || distance(nearest) <= 8 ? nearest : price;
}
export function importDrawingPackage(input: unknown, existing: Drawing[]): Drawing[] {
  if (!input || typeof input !== 'object' || (input as { version?: unknown }).version !== 1) throw new Error('Unsupported drawing file');
  const imported = parseDrawings((input as { drawings?: unknown }).drawings).map(d => ({ ...d, id: randomId() }));
  return parseDrawings([...existing, ...imported]);
}
