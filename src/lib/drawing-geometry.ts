import type { Anchor, Candle, Drawing } from './types';
import { DRAWING_SPECS, defaultDrawingLevels } from './drawings';
import { anchoredVwap, arcThrough, copiedBars, cursorRectangle, ghostBars, legRatios, lineThrough, pitchforkAnchors, regressionTrend, volumeProfile, type drawingCalculations, type Pixel } from './drawing-math';

export type DrawingPrimitive = { kind: 'line' | 'polyline' | 'polygon' | 'path' | 'rect' | 'ellipse' | 'text' | 'image' | 'link'; attrs: Record<string, string | number>; text?: string };
export type GeometryEnvironment = { width: number; height: number; candles: Candle[]; interval: number; project: (anchor: Anchor) => Pixel | null; calculations?: ReturnType<typeof drawingCalculations> };
export const LEGACY_DRAWINGS = new Set(['trend', 'ray', 'horizontal', 'vertical', 'rectangle', 'ellipse', 'triangle', 'channel', 'fib', 'fib-extension', 'arrow', 'text', 'note', 'price-label', 'icon', 'brush', 'highlighter', 'measure', 'price-range', 'date-range', 'long-position', 'short-position']);

export function drawingGeometry(d: Drawing, points: Pixel[], env: GeometryEnvironment): DrawingPrimitive[] {
  if (!points.length || LEGACY_DRAWINGS.has(d.type)) return [];
  const [a, b = a, c = b, e = c] = points, out: DrawingPrimitive[] = [];
  const add = (kind: DrawingPrimitive['kind'], attrs: DrawingPrimitive['attrs'], text?: string) => out.push({ kind, attrs, ...(text !== undefined ? { text } : {}) });
  const line = (a: Pixel, b: Pixel, attrs: DrawingPrimitive['attrs'] = {}) => add('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...attrs });
  const poly = (p: Pixel[], filled = false, attrs: DrawingPrimitive['attrs'] = {}) => add(filled ? 'polygon' : 'polyline', { points: p.map(p => `${p.x},${p.y}`).join(' '), fill: filled ? d.color : 'none', fillOpacity: filled ? d.style?.fillOpacity ?? .08 : 1, ...attrs });
  const label = (p: Pixel, text: string, attrs: DrawingPrimitive['attrs'] = {}) => add('text', { x: p.x, y: p.y, fill: d.color, stroke: 'none', fontSize: d.style?.fontSize ?? 12, ...attrs }, text);
  const rect = (a: Pixel, b: Pixel, attrs: DrawingPrimitive['attrs'] = {}) => add('rect', { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.max(1, Math.abs(b.x - a.x)), height: Math.max(1, Math.abs(b.y - a.y)), fill: d.color, fillOpacity: d.style?.fillOpacity ?? .08, ...attrs });
  const circle = (p: Pixel, radius: number, attrs: DrawingPrimitive['attrs'] = {}) => add('ellipse', { cx: p.x, cy: p.y, rx: Math.max(.1, radius), ry: Math.max(.1, radius), fill: 'none', ...attrs });
  const through = (a: Pixel, b: Pixel, ray = false, attrs: DrawingPrimitive['attrs'] = {}) => { const clipped = lineThrough(a, b, env.width, env.height, ray); if (clipped) line(...clipped, attrs); };
  const at = (anchor: Anchor) => env.project(anchor);
  const pp = (time: number, price: number) => at({ time, price });
  const levels = d.style?.fibLevels ?? defaultDrawingLevels(d.type);
  const length = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const type = d.type;
  const cursorLayout = d.geometryVersion === 2;
  if (type === 'extended-line') through(a, b);
  else if (type === 'horizontal-ray') line(a, { x: env.width, y: a.y });
  else if (type === 'crossline') { line({ x: 0, y: a.y }, { x: env.width, y: a.y }); line({ x: a.x, y: 0 }, { x: a.x, y: env.height }); }
  else if (type === 'info-line' || type === 'trend-angle' || type === 'forecast') {
    line(a, b);
    const delta = d.points[1].price - d.points[0].price, percent = delta / d.points[0].price * 100, bars = Math.round((d.points[1].time - d.points[0].time) / (env.interval * 60));
    const angle = Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI;
    label({ x: (a.x + b.x) / 2 + 5, y: (a.y + b.y) / 2 - 8 }, `${type === 'trend-angle' ? `${angle.toFixed(1)}° · ` : type === 'forecast' ? 'Forecast · ' : ''}${delta.toFixed(3)} (${percent.toFixed(2)}%) · ${bars} bars`);
    if (type === 'trend-angle') { line(a, { x: a.x + 35, y: a.y }, { strokeDasharray: '3 3' }); add('path', { d: `M${a.x + 25},${a.y}A25,25 0 0,${b.y < a.y ? 0 : 1} ${a.x + 25 * Math.cos(angle * Math.PI / 180)},${a.y - 25 * Math.sin(angle * Math.PI / 180)}`, fill: 'none' }); }
    if (type === 'forecast') { circle(b, 5); line(a, { x: a.x, y: b.y }, { strokeDasharray: '3 3' }); line({ x: a.x, y: b.y }, b, { strokeDasharray: '3 3' }); }
  } else if (type === 'regression') {
    const r = env.calculations ? env.calculations.regression(d.points[0].time, d.points[1].time) : regressionTrend(env.candles, d.points[0].time, d.points[1].time);
    if (r) { for (const offset of [-2, 0, 2]) { const p = r.points.map(p => pp(p.time, p.price + offset * r.deviation)).filter((p): p is Pixel => !!p); if (cursorLayout && p.length > 1) { const first = p[0], last = p.at(-1)!, atX = (x: number) => ({ x, y: first.y + (last.y - first.y) * (x - first.x) / (last.x - first.x || 1) }); const start = atX(a.x), end = atX(b.x); if (!offset) { line(a, start, { strokeDasharray: '3 3', strokeOpacity: .45 }); line(end, b, { strokeDasharray: '3 3', strokeOpacity: .45 }); } line(start, end, offset ? { strokeDasharray: '5 4' } : {}); } else poly(p, false, offset ? { strokeDasharray: '5 4' } : {}); } label(a, `Regression · R² ${r.r2.toFixed(3)} · σ ${r.deviation.toFixed(3)}`); }
    else label(a, 'Regression needs at least two loaded candles');
  } else if (type === 'flat-channel') { const left = Math.min(a.x, b.x, c.x), right = Math.max(a.x, b.x, c.x), y = (x: number) => b.y + (c.y - b.y) * (x - b.x) / (c.x - b.x || 1); poly([{ x: left, y: a.y }, { x: right, y: a.y }, { x: right, y: y(right) }, { x: left, y: y(left) }], true); line({ x: left, y: a.y }, { x: right, y: a.y }); line({ x: left, y: y(left) }, { x: right, y: y(right) }); }
  else if (type === 'disjoint-channel') { poly([a, b, e, c], true); line(a, b); line(c, e); line({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, { x: (b.x + e.x) / 2, y: (b.y + e.y) / 2 }, { strokeDasharray: '5 4' }); }
  else if (type.endsWith('pitchfork') || type === 'pitchfork') {
    const anchors = pitchforkAnchors(d.points, type as Parameters<typeof pitchforkAnchors>[1]);
    const origin = at(anchors.origin), destination = at(anchors.destination);
    if (origin && destination) {
      through(origin, destination, true); line(b, c, { strokeDasharray: '4 4' });
      for (const p of [b, c]) through(p, { x: p.x + destination.x - origin.x, y: p.y + destination.y - origin.y }, true);
      label(origin, DRAWING_SPECS[type].name);
    }
  } else if (type === 'fib-channel' || type === 'rotated-rectangle') {
    const dx = b.x - a.x, dy = b.y - a.y, t = ((c.x - a.x) * dx + (c.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const ox = c.x - a.x - t * dx, oy = c.y - a.y - t * dy;
    const frame = cursorLayout ? cursorRectangle(a, b, c) : [a, b, { x: b.x + ox, y: b.y + oy }, { x: a.x + ox, y: a.y + oy }];
    poly(frame, true);
    if (type === 'fib-channel') for (const level of levels) { const offset = { x: frame[3].x - a.x, y: frame[3].y - a.y }, p = { x: a.x + offset.x * level, y: a.y + offset.y * level }, q = { x: frame[1].x + offset.x * level, y: frame[1].y + offset.y * level }; line(p, q); label(p, String(level)); }
  } else if (type === 'fib-timezone' || type === 'fib-time') {
    const fib = levels;
    const base = type === 'fib-time' ? c : a, unit = b.x - a.x || 1;
    for (const level of fib) { const x = base.x + unit * level; line({ x, y: 0 }, { x, y: env.height }); label({ x: x + 3, y: 20 }, String(level)); }
  } else if (type === 'fib-fan' || type === 'pitchfan') {
    if (type === 'pitchfan') { for (const level of levels) { const target = { x: b.x + (c.x - b.x) * level, y: b.y + (c.y - b.y) * level }; through(a, target, true); label(target, String(level)); } }
    else for (const level of levels.filter(l => l > 0)) { const target = { x: b.x, y: a.y + (b.y - a.y) * level }; through(a, target, true); label(target, String(level)); }
  } else if (type === 'fib-circles' || type === 'fib-arcs') {
    for (const level of levels.filter(l => l > 0)) {
      const r = length * level;
      if (type === 'fib-circles') circle(a, r);
      else add('path', { d: `M${a.x - r},${a.y}A${r},${r} 0 0,${b.y < a.y ? 1 : 0} ${a.x + r},${a.y}`, fill: 'none' });
      label({ x: a.x + r, y: a.y - 3 }, String(level));
    }
  } else if (type === 'fib-spiral') {
    const endAngle = Math.atan2(b.y - a.y, b.x - a.x), turns = d.style?.cycles ?? 4, growth = Math.log((1 + Math.sqrt(5)) / 2) / (Math.PI / 2);
    const p = Array.from({ length: 257 }, (_, i) => { const theta = i / 256 * turns * 2 * Math.PI, end = turns * 2 * Math.PI, r = length * Math.exp(growth * (theta - end)); return { x: a.x + r * Math.cos(theta - end + endAngle), y: a.y + r * Math.sin(theta - end + endAngle) }; }); poly(p);
  } else if (type === 'fib-wedge' || type === 'sector') {
    const start = Math.atan2(b.y - a.y, b.x - a.x), end = Math.atan2(c.y - a.y, c.x - a.x), span = (end - start + 2 * Math.PI) % (2 * Math.PI);
    const radii = type === 'sector' ? [1] : levels.filter(l => l > 0);
    for (const level of radii) { const r = length * level, p = Array.from({ length: 65 }, (_, i) => ({ x: a.x + r * Math.cos(start + span * i / 64), y: a.y + r * Math.sin(start + span * i / 64) })); poly(type === 'sector' ? [a, ...p] : p, type === 'sector'); if (type === 'fib-wedge') label(p.at(-1)!, String(level)); }
    line(a, b); line(a, c);
  } else if (type.startsWith('gann-')) {
    const scale = d.style?.gannScale ?? Math.max(.000001, Math.abs(d.points[1].price - d.points[0].price) / Math.max(1, Math.abs(d.points[1].time - d.points[0].time) / (env.interval * 60)));
    if (type === 'gann-fan') {
      const direction = d.points[1].price >= d.points[0].price ? 1 : -1;
      for (const ratio of [1 / 8, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 8]) {
        const p = pp(d.points[0].time + env.interval * 60 * 20, d.points[0].price + direction * scale * ratio * 20);
        if (p) { through(a, p, true); const end = lineThrough(a, p, env.width, env.height, true)?.[1] ?? p; label({ x: Math.max(2, end.x - 28), y: Math.max(14, end.y - 4) }, `${ratio >= 1 ? `${ratio}:1` : `1:${Math.round(1 / ratio)}`}`); }
      }
    } else {
      let corner = b;
      if (type === 'gann-square-fixed') { const p = pp(d.points[1].time, d.points[0].price + Math.sign(d.points[1].price - d.points[0].price || 1) * scale * Math.abs(d.points[1].time - d.points[0].time) / (env.interval * 60)); if (p) corner = p; }
      rect(a, corner);
      const grid = d.style?.fibLevels ?? [0, .25, .5, .75, 1];
      for (const r of grid) { const x = a.x + (corner.x - a.x) * r, y = a.y + (corner.y - a.y) * r; line({ x, y: a.y }, { x, y: corner.y }); line({ x: a.x, y }, { x: corner.x, y }); }
      if (type !== 'gann-box') { line(a, corner); line({ x: a.x, y: corner.y }, { x: corner.x, y: a.y }); for (const r of [.25, .5, .75]) { line(a, { x: corner.x, y: a.y + (corner.y - a.y) * r }); line(a, { x: a.x + (corner.x - a.x) * r, y: corner.y }); } }
    }
    label({ x: a.x + 5, y: a.y - 8 }, `${DRAWING_SPECS[type].name} · ${scale.toPrecision(3)} price/bar`);
  } else if (['xabcd', 'cypher', 'abcd', 'head-shoulders', 'triangle-pattern', 'three-drives'].includes(type) || type.startsWith('elliott-')) {
    poly(points);
    const labels = type === 'xabcd' || type === 'cypher' ? ['X', 'A', 'B', 'C', 'D'] : type === 'abcd' ? ['A', 'B', 'C', 'D'] : type === 'head-shoulders' ? ['Start', 'LS', 'N1', 'Head', 'N2', 'RS', 'End'] : type === 'three-drives' ? ['0', '1', 'A', '2', 'B', '3', 'C'] : type === 'elliott-impulse' ? ['0', '(1)', '(2)', '(3)', '(4)', '(5)'] : type === 'elliott-correction' ? ['0', '(A)', '(B)', '(C)'] : type === 'elliott-triangle' ? ['0', '(A)', '(B)', '(C)', '(D)', '(E)'] : type === 'elliott-double' ? ['0', '(W)', '(X)', '(Y)'] : type === 'elliott-triple' ? ['0', '(W)', '(X)', '(Y)', '(X)', '(Z)'] : ['A', 'B', 'C', 'D'];
    points.forEach((p, i) => { circle(p, 3); label({ x: p.x + 4, y: p.y + (i % 2 ? 17 : -8) }, labels[i] ?? String(i)); });
    if (type === 'xabcd' || type === 'cypher') { poly([a, b, c], true); poly([c, e, points[4]], true); line(a, c, { strokeDasharray: '4 4' }); line(c, points[4], { strokeDasharray: '4 4' }); }
    if (type === 'triangle-pattern') { through(a, c); through(b, e); }
    if (type === 'head-shoulders') line(points[2], points[4], { strokeDasharray: '4 4' });
    if (['xabcd', 'cypher', 'abcd', 'three-drives'].includes(type)) legRatios(d.points).forEach((ratio, i) => label({ x: (points[i + 1].x + points[i + 2].x) / 2, y: (points[i + 1].y + points[i + 2].y) / 2 - 5 }, ratio === null ? 'undefined ratio' : ratio.toFixed(3), { fontSize: 10 }));
  } else if (type === 'cyclic-lines' || type === 'time-cycles' || type === 'sine-line') {
    const unit = Math.max(4, Math.abs(b.x - a.x)), count = d.style?.cycles ?? 8;
    if (type === 'cyclic-lines') for (let i = 0; i <= count; i++) { const x = cursorLayout ? a.x + (b.x - a.x) * i / count : a.x + unit * i; line({ x, y: 0 }, { x, y: env.height }); }
    else if (type === 'time-cycles') for (let i = 0; i < count; i++) { if (cursorLayout) { const start = { x: a.x + (b.x - a.x) * i / count, y: a.y + (b.y - a.y) * i / count }, end = { x: a.x + (b.x - a.x) * (i + 1) / count, y: a.y + (b.y - a.y) * (i + 1) / count }, radius = Math.max(.1, Math.hypot(end.x - start.x, end.y - start.y) / 2); add('path', { d: `M${start.x},${start.y}A${radius},${radius} 0 0,1 ${end.x},${end.y}`, fill: 'none' }); } else add('path', { d: `M${a.x + unit * i},${a.y}a${unit / 2},${unit / 2} 0 0,1 ${unit},0`, fill: 'none' }); }
    else poly(Array.from({ length: 257 }, (_, i) => ({ x: cursorLayout ? a.x + (b.x - a.x) * i / 256 : a.x + unit * count * i / 256, y: a.y + (cursorLayout ? (b.y - a.y) * i / 256 : 0) + Math.max(8, Math.abs(b.y - a.y) / (cursorLayout ? 2 : 1)) * Math.sin(i / 256 * count * 2 * Math.PI) })));
  } else if (type === 'anchored-vwap') {
    const p = (env.calculations ? env.calculations.vwap(d.points[0].time) : anchoredVwap(env.candles, d.points[0].time)).map(at).filter((p): p is Pixel => !!p); if (cursorLayout && p.length) line(a, p[0], { strokeDasharray: '3 3', strokeOpacity: .45 }); poly(p); label(cursorLayout ? a : p[0] ?? a, p.length ? 'Anchored VWAP · HLC3' : 'No loaded bars with volume at this anchor');
  } else if (type === 'fixed-volume-profile' || type === 'anchored-volume-profile') {
    const profile = env.calculations ? env.calculations.profile(d.points[0].time, type === 'fixed-volume-profile' ? d.points[1].time : Infinity, d.style?.profileRows ?? 24, d.style?.valueArea ?? .7) : volumeProfile(env.candles, d.points[0].time, type === 'fixed-volume-profile' ? d.points[1].time : Infinity, d.style?.profileRows ?? 24, d.style?.valueArea ?? .7);
    if (!profile) label(a, 'No loaded volume in this range');
    else {
      const peak = Math.max(...profile.bins.map(bin => bin.volume)), x = cursorLayout ? type === 'fixed-volume-profile' ? Math.min(a.x, b.x) : a.x : pp(profile.start, profile.pocPrice)?.x ?? a.x, maxWidth = Math.max(50, Math.min(180, Math.abs((cursorLayout && type === 'fixed-volume-profile' ? b.x : pp(profile.end, profile.pocPrice)?.x ?? b.x) - x) * .4));
      if (cursorLayout) { const top = pp(profile.start, profile.bins.at(-1)!.high)?.y ?? a.y, bottom = pp(profile.start, profile.bins[0].low)?.y ?? a.y; line(a, { x: a.x, y: Math.max(Math.min(top, bottom), Math.min(Math.max(top, bottom), a.y)) }, { strokeDasharray: '3 3', strokeOpacity: .45 }); if (type === 'fixed-volume-profile') line({ x: b.x, y: top }, { x: b.x, y: bottom }, { strokeDasharray: '3 3', strokeOpacity: .45 }); }
      profile.bins.forEach((bin, i) => { const top = pp(profile.start, bin.high), bottom = pp(profile.start, bin.low); if (top && bottom) rect({ x, y: top.y }, { x: x + bin.volume / peak * maxWidth, y: bottom.y }, { fill: i >= profile.lower && i <= profile.upper ? '#2962ff' : '#92969a', fillOpacity: .45, stroke: 'none' }); });
      const poc = pp(profile.start, profile.pocPrice); if (poc) { line(cursorLayout ? { x, y: poc.y } : poc, { x: x + maxWidth, y: poc.y }, { stroke: '#f23645' }); label({ x: x + 3, y: poc.y - 5 }, `POC ${profile.pocPrice.toFixed(3)}`, { fill: '#f23645', fontSize: 10 }); }
      label({ x: x + 3, y: (pp(profile.start, profile.bins.at(-1)!.high)?.y ?? a.y) - 18 }, 'Volume profile · OHLCV estimate', { fontSize: 11 });
    }
  } else if (type === 'bars-pattern' || type === 'ghost-feed') {
    let bars: Candle[];
    if (type === 'bars-pattern') bars = copiedBars(d.samples ?? [], d.points[2]);
    else if (cursorLayout) bars = ghostBars(d.points, env.interval);
    else {
      const count = Math.min(64, Math.max(2, Math.round(Math.abs(d.points[2].time - d.points[0].time) / (env.interval * 60))));
      bars = Array.from({ length: count }, (_, i) => { const time = d.points[0].time + (d.points[2].time - d.points[0].time) * i / (count - 1), fraction = i / (count - 1); const open = d.points[0].price + (d.points[2].price - d.points[0].price) * fraction, wave = (d.points[1].price - (d.points[0].price + d.points[2].price) / 2) * Math.sin(fraction * Math.PI); const close = open + wave; return { time, open, close, high: Math.max(open, close), low: Math.min(open, close), volume: 0 }; });
    }
    for (const bar of bars) { const h = pp(bar.time, bar.high), l = pp(bar.time, bar.low), o = pp(bar.time, bar.open), close = pp(bar.time, bar.close); if (h && l && o && close) { const color = bar.close >= bar.open ? '#049981' : '#f23645'; line(h, l, { stroke: color }); rect({ x: o.x - 2, y: o.y }, { x: close.x + 2, y: close.y }, { fill: color, stroke: color, fillOpacity: .55 }); } }
    label(type === 'bars-pattern' ? c : a, type === 'bars-pattern' ? `${bars.length} copied bars` : 'Ghost feed · hypothetical candles');
  } else if (type === 'circle') circle(a, length, { fill: d.color, fillOpacity: d.style?.fillOpacity ?? .08 });
  else if (type === 'polyline' || type === 'path') { poly(points); if (type === 'path' && points.length > 1) arrowHead(points.at(-2)!, points.at(-1)!); }
  else if (type === 'arc') add('path', { d: cursorLayout ? arcThrough(a, c, b) : arcThrough(a, b, c), fill: 'none' });
  else if (type === 'curve') add('path', { d: cursorLayout ? `M${a.x},${a.y}Q${b.x},${b.y} ${c.x},${c.y}` : `M${a.x},${a.y}Q${c.x},${c.y} ${b.x},${b.y}`, fill: 'none' });
  else if (type === 'double-curve') add('path', { d: cursorLayout ? `M${a.x},${a.y}C${b.x},${b.y} ${c.x},${c.y} ${e.x},${e.y}` : `M${a.x},${a.y}C${c.x},${c.y} ${e.x},${e.y} ${b.x},${b.y}`, fill: 'none' });
  else if (type === 'arrow-marker' || type.startsWith('arrow-')) {
    if (type === 'arrow-marker') { line(a, b, { strokeWidth: Math.max(5, d.style?.lineWidth ?? 5) }); arrowHead(a, b, 17); }
    else { const direction = type === 'arrow-up' ? -Math.PI / 2 : type === 'arrow-down' ? Math.PI / 2 : type === 'arrow-left' ? Math.PI : 0, from = { x: a.x - 16 * Math.cos(direction), y: a.y - 16 * Math.sin(direction) }; line(from, a, { strokeWidth: 3 }); arrowHead(from, a, 10); }
  } else if (type === 'image') {
    if (d.image) add('image', { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.max(20, Math.abs(b.x - a.x)), height: Math.max(20, Math.abs(b.y - a.y)), href: d.image, preserveAspectRatio: 'xMidYMid meet' });
    else { rect(a, b); label(a, 'Upload image in drawing settings'); }
  } else if (type === 'table') {
    const cells = d.cells ?? [['Setup', 'Value'], ['Entry', '']], w = 110, h = 26;
    cells.forEach((row, i) => row.forEach((cell, j) => { const p = { x: a.x + j * w, y: a.y + i * h }; rect(p, { x: p.x + w, y: p.y + h }, { fill: 'white', fillOpacity: .94 }); label({ x: p.x + 5, y: p.y + 18 }, cell.length > 16 ? `${cell.slice(0, 15)}…` : cell, { fontSize: Math.min(14, d.style?.fontSize ?? 12) }); }));
  } else if (type === 'emoji') label(a, d.style?.emoji ?? '😀', { fontSize: d.style?.fontSize ?? 28, fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", sans-serif' });
  else if (type === 'flag-mark') { line(a, { x: a.x, y: a.y - 32 }); poly([{ x: a.x, y: a.y - 32 }, { x: a.x + 32, y: a.y - 32 }, { x: a.x + 23, y: a.y - 22 }, { x: a.x + 32, y: a.y - 12 }, { x: a.x, y: a.y - 12 }], true); }
  else if (type === 'pin') { line(a, { x: a.x, y: a.y - 20 }); circle({ x: a.x, y: a.y - 26 }, 8, { fill: d.color, fillOpacity: 1 }); label({ x: a.x + 12, y: a.y - 22 }, d.text ?? 'Pin'); }
  else if (type === 'signpost') { line(a, { x: a.x, y: a.y - 38 }); poly([{ x: a.x, y: a.y - 38 }, { x: a.x + 110, y: a.y - 38 }, { x: a.x + 120, y: a.y - 26 }, { x: a.x + 110, y: a.y - 14 }, { x: a.x, y: a.y - 14 }], true); label({ x: a.x + 5, y: a.y - 21 }, (d.text ?? 'Signpost').slice(0, 16)); }
  else if (type === 'price-note' || type === 'callout' || type === 'comment' || type === 'linked-post' || type === 'idea') {
    const p = type === 'price-note' || type === 'callout' ? b : a, fontSize = d.style?.fontSize ?? 14, lineHeight = fontSize + 4, wrap = Math.max(8, Math.floor(196 / (fontSize * .6))), lines = (d.text ?? DRAWING_SPECS[type].name).split('\n').flatMap(s => s.match(new RegExp(`.{1,${wrap}}`, 'g')) ?? ['']), h = Math.max(34, lines.length * lineHeight + 10) + (type === 'price-note' ? lineHeight : 0) + (['linked-post', 'idea'].includes(type) ? 24 : 0);
    if (type === 'price-note' || type === 'callout') { line(a, p); circle(a, 3); }
    rect({ x: p.x, y: p.y - 20 }, { x: p.x + 210, y: p.y - 20 + h }, { rx: 4, fill: 'white', fillOpacity: .94 });
    lines.forEach((text, i) => label({ x: p.x + 7, y: p.y + i * lineHeight }, text, { fontSize }));
    if (type === 'price-note') label({ x: p.x + 7, y: p.y + lines.length * lineHeight }, d.points[0].price.toFixed(3), { fontSize });
    if (type === 'linked-post' || type === 'idea') { if (d.url) add('link', { x: p.x + 7, y: p.y + lines.length * lineHeight + 4, href: d.url }, type === 'idea' ? 'Open idea ↗' : 'Open linked post ↗'); else label({ x: p.x + 7, y: p.y + lines.length * lineHeight + 4 }, 'Set URL in drawing settings'); }
  }
  if (!out.length) label(a, DRAWING_SPECS[type].name);
  return out;

  function arrowHead(a: Pixel, b: Pixel, length = 10) {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    poly([{ x: b.x - length * Math.cos(angle - .45), y: b.y - length * Math.sin(angle - .45) }, b, { x: b.x - length * Math.cos(angle + .45), y: b.y - length * Math.sin(angle + .45) }]);
  }
}
