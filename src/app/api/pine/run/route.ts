import { NextRequest, NextResponse } from 'next/server';
import type { Candle, CustomScriptBox, CustomScriptDrawingData, CustomScriptInput, CustomScriptInputValue, CustomScriptLabel, CustomScriptLine, CustomScriptLinefill, CustomScriptPlot, CustomScriptPlotPoint, CustomScriptPolyline, CustomScriptResult } from '@/lib/types';
import { pineWorkerCall } from '@/server/pine-worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type EnginePlotMeta = { id: string; kind: string; title: string; type: string; overlay: boolean; defaultColor?: string | null; display?: string; linewidth?: number };
type EngineInputMeta = { id: string; type: string; title: string; default: CustomScriptInputValue; minval?: number | string; maxval?: number | string; step?: number | string; options?: CustomScriptInputValue[]; group?: string; inline?: string; tooltip?: string; display?: string };
type EnginePoint = { t: number; v?: number; color?: string };
type EngineShape = { id: string; t: number; v: number; kind: string; location: string; style: string; size: string | number; offsetPx?: number; offsetBars?: number; char?: string; color?: string };
type EngineFill = { id: string; refs: string[]; color?: string };
type EngineDrawing = {
  id: string; kind: string;
  t?: number; price?: number; text?: string; textcolor?: string;
  t1?: number; price1?: number; t2?: number; price2?: number;
  t3?: number; price3?: number; t4?: number; price4?: number;
  points?: { t: number; price: number }[];
  color?: string; bgcolor?: string | null; width?: number; style?: string; extend?: string;
  size?: string | number; curved?: boolean; closed?: boolean;
};
type EnginePayload = {
  plots: Record<string, EnginePoint[]>;
  shapes: EngineShape[];
  fills: EngineFill[];
  hlines: { id: string; price: number; color?: string }[];
  bgcolors: ({ id: string; color: string } | { id: string; spans: { t: number; color: string }[] })[];
  drawings?: EngineDrawing[];
  plotsMeta: EnginePlotMeta[] | null;
  inputsSchema: EngineInputMeta[];
  title?: string | null;
  overlay?: boolean | null;
  errors: unknown[];
};

// Engine plot types -> fork's CustomScriptPlot.style vocabulary.
const PLOT_STYLE_MAP: Record<string, CustomScriptPlot['style']> = {
  line: 'line', linebr: 'linebr', stepline: 'stepline', steplinebr: 'steplinebr',
  stepline_diamond: 'stepline_diamond',
  histogram: 'histogram', columns: 'columns',
  area: 'area', areabr: 'areabr',
  circles: 'circles', cross: 'cross',
  bar: 'bar', candle: 'candle', plotcandle: 'candle',
  shape: 'shape', plotshape: 'shape', char: 'char', plotchar: 'char', plotarrow: 'shape',
};
const COLOR_FALLBACK = '#2962ff';
const LABEL_SIZE_PX: Record<string, number> = { auto: 11, tiny: 9, small: 10, normal: 12, large: 14, huge: 18 };

function mapPlots(payload: EnginePayload, overlay: boolean, barTimes: number[]): CustomScriptPlot[] {
  const meta = payload.plotsMeta ?? [];
  const metaById = new Map(meta.map(m => [m.id, m]));
  const hlineById = new Map(payload.hlines.map(h => [h.id, h]));
  const emittedHlineIds = new Set<string>();
  const plots: CustomScriptPlot[] = [];
  const point = (p: EnginePoint): CustomScriptPlotPoint => ({ time: p.t, value: p.v, ...(p.color ? { color: p.color } : {}) });
  const hlineSpanPoints = (price: number): CustomScriptPlotPoint[] =>
    barTimes.length >= 2
      ? [{ time: barTimes[0], value: price }, { time: barTimes[barTimes.length - 1], value: price }]
      : [{ time: barTimes[0] ?? 0, value: price }];

  for (const metaEntry of meta) {
    if (metaEntry.kind === 'fill' || metaEntry.kind === 'plotshape' || metaEntry.kind === 'plotchar' || metaEntry.kind === 'plotarrow') {
      continue;
    }
    const series = payload.plots[metaEntry.id] ?? [];
    const title = metaEntry.title || metaEntry.id;
    const color = metaEntry.defaultColor || COLOR_FALLBACK;
    const forceOverlay = !overlay && Boolean(metaEntry.overlay);
    if (metaEntry.kind === 'hline') {
      const hlineEntry = hlineById.get(metaEntry.id);
      const last = series.findLast(p => p.v !== undefined);
      const price = hlineEntry?.price ?? last?.v;
      if (price !== undefined && Number.isFinite(price)) {
        emittedHlineIds.add(metaEntry.id);
        plots.push({
          id: metaEntry.id,
          title,
          style: 'hline',
          color: hlineEntry?.color ?? series[series.length - 1]?.color ?? color,
          width: 1,
          forceOverlay,
          data: hlineSpanPoints(price),
        });
      }
      continue;
    }
    // Raw bgcolor plot: per-bar background color.
    if (metaEntry.kind === 'bgcolor') {
      if (series.length) plots.push({ id: metaEntry.id, title, style: 'background', color: COLOR_FALLBACK, width: 1, forceOverlay, data: series.map(point) });
      continue;
    }
    // Raw barcolor plot: per-bar candle color.
    if (metaEntry.kind === 'barcolor') {
      if (series.length) plots.push({ id: metaEntry.id, title, style: 'barcolor', color: COLOR_FALLBACK, width: 1, forceOverlay, data: series.map(point) });
      continue;
    }
    const style = PLOT_STYLE_MAP[metaEntry.type] ?? 'line';
    const data: CustomScriptPlotPoint[] = series.map(p => {
      const mapped = point(p);
      if (style === 'shape' || style === 'char') {
        if (p.v !== undefined && p.v > 0) return { time: p.t, value: p.v, shape: 'circle', location: 'abovebar', color: p.color ?? color };
        return null;
      }
      return mapped;
    }).filter((value): value is CustomScriptPlotPoint => value !== null);
    plots.push({
      id: metaEntry.id,
      title,
      style,
      color,
      autoColor: metaEntry.defaultColor == null,
      width: typeof metaEntry.linewidth === 'number' && metaEntry.linewidth >= 1 ? Math.min(4, Math.round(metaEntry.linewidth)) : 1,
      forceOverlay,
      ...(metaEntry.display ? { display: metaEntry.display } : {}),
      data,
    });
  }

  // Shapes (plotshape / plotchar / plotarrow markers serialized in payload.shapes).
  const byId = new Map<string, CustomScriptPlotPoint[]>();
  for (const shape of payload.shapes) {
    const list = byId.get(shape.id) ?? [];
    const pxSize = typeof shape.size === 'number' ? shape.size : LABEL_SIZE_PX[String(shape.size)] ?? 10;
    list.push({
      time: shape.t,
      value: shape.v,
      shape: shape.char ? undefined : shape.style,
      text: shape.char || undefined,
      location: shape.location,
      color: shape.color,
      size: pxSize,
    });
    byId.set(shape.id, list);
  }
  for (const [id, data] of byId) {
    if (!data.length) continue;
    const shapeMeta = metaById.get(id);
    const shapeStyle: CustomScriptPlot['style'] = shapeMeta?.kind === 'plotchar' ? 'char' : 'shape';
    const forceOverlay = !overlay && Boolean(shapeMeta?.overlay);
    plots.push({
      id: shapeMeta ? id : 'shape/' + id,
      title: shapeMeta?.title || 'Shape',
      style: shapeStyle,
      color: data[0].color ?? shapeMeta?.defaultColor ?? COLOR_FALLBACK,
      width: 1,
      forceOverlay,
      data,
    });
  }

  // hline() calls without a plot-meta entry.
  payload.hlines.forEach((hline, index) => {
    if (hline.id && emittedHlineIds.has(hline.id)) return;
    if (!Number.isFinite(hline.price)) return;
    plots.push({
      id: hline.id || ('hline/' + index),
      title: 'Level',
      style: 'hline',
      color: hline.color ?? COLOR_FALLBACK,
      width: 1,
      forceOverlay: false,
      data: hlineSpanPoints(hline.price),
    });
  });

  // bgcolor()/barcolor() results arriving outside plotsMeta.
  payload.bgcolors.forEach((bg, index) => {
    const id = bg.id ?? 'bg' + index;
    const bgMeta = metaById.get(id);
    if (bgMeta && (payload.plots[id]?.length ?? 0) > 0) return;
    const data = 'color' in bg
      ? barTimes.map(t => ({ time: t, color: bg.color }))
      : bg.spans.map(span => ({ time: span.t, color: span.color }));
    const style: CustomScriptPlot['style'] = bgMeta?.kind === 'barcolor' ? 'barcolor' : 'background';
    plots.push({ id, title: bgMeta?.title || 'Background', style, color: COLOR_FALLBACK, width: 1, forceOverlay: !overlay && Boolean(bgMeta?.overlay), data });
  });

  // fill() calls: band between two plot/hline ids.
  const plotById = new Map(plots.map(p => [p.id, p]));
  for (const fill of payload.fills) {
    if (fill.refs.length !== 2) continue;
    const [a, b] = fill.refs;
    const fillMeta = metaById.get(fill.id);
    const fillColor = fill.color ?? fillMeta?.defaultColor ?? COLOR_FALLBACK;
    const sourcePts = payload.plots[a]?.length
      ? payload.plots[a].map(pa => ({ time: pa.t, color: fillColor }))
      : (plotById.get(a)?.data ?? []).map(pa => ({ time: pa.time, color: fillColor }));
    if (!sourcePts.length) continue;
    plots.push({
      id: 'fill/' + fill.id,
      title: fillMeta?.title && fillMeta.title !== fill.id ? fillMeta.title : 'Fill',
      style: 'fill',
      color: fillColor,
      width: 1,
      forceOverlay: !overlay && Boolean(fillMeta?.overlay),
      plot1: a,
      plot2: b,
      fillgaps: true,
      data: sourcePts,
    });
  }

  // Histogram-first ordering matches TradingView pane stacking.
  return plots.sort((a, b) => (a.style === 'histogram' ? -1 : 0) - (b.style === 'histogram' ? -1 : 0));
}

function mapDrawings(rawDrawings: EngineDrawing[] | undefined, barTimes: number[]): CustomScriptDrawingData | undefined {
  if (!rawDrawings?.length) return undefined;
  const lines: CustomScriptLine[] = [];
  const boxes: CustomScriptBox[] = [];
  const labels: CustomScriptLabel[] = [];
  const polylines: CustomScriptPolyline[] = [];
  const linefills: CustomScriptLinefill[] = [];
  for (const d of rawDrawings) {
    if ((d.kind === 'trendline' || d.kind === 'ray' || d.kind === 'extended') && d.t1 != null && d.t2 != null && Number.isFinite(d.price1) && Number.isFinite(d.price2)) {
      lines.push({
        id: d.id, xloc: 'bar_time', forceOverlay: false,
        x1: d.t1 * 1000, y1: Number(d.price1), x2: d.t2 * 1000, y2: Number(d.price2),
        extend: d.extend ?? 'none', color: d.color ?? COLOR_FALLBACK, width: d.width ?? 1, style: d.style ?? 'solid',
      });
    } else if (d.kind === 'box' && d.t1 != null && d.t2 != null && Number.isFinite(d.price1) && Number.isFinite(d.price2)) {
      boxes.push({
        id: d.id, xloc: 'bar_time', forceOverlay: false,
        left: d.t1 * 1000, top: Number(d.price1), right: d.t2 * 1000, bottom: Number(d.price2),
        extend: d.extend ?? 'none', borderColor: d.color ?? COLOR_FALLBACK, borderWidth: d.width ?? 1, borderStyle: d.style ?? 'solid',
        background: d.bgcolor ?? 'transparent', text: d.text ?? '', textColor: '#d1d4dc', textSize: 11,
        textHAlign: 'center', textVAlign: 'center', textWrap: false, fontFamily: 'inherit', bold: false, italic: false,
      });
    } else if (d.kind === 'label' && d.t != null && Number.isFinite(d.price)) {
      labels.push({
        id: d.id, xloc: 'bar_time', forceOverlay: false,
        x: d.t * 1000, y: Number(d.price), yloc: 'price',
        text: d.text ?? '', color: d.color ?? 'transparent', textColor: d.textcolor ?? '#ffffff',
        size: typeof d.size === 'number' ? d.size : LABEL_SIZE_PX[String(d.size)] ?? 11,
        style: 'style_' + String(d.style ?? 'label_down').replace(/^style_/, ''),
        textAlign: 'center', tooltip: '', fontFamily: 'inherit', bold: false, italic: false,
      });
    } else if (d.kind === 'polyline' && Array.isArray(d.points) && d.points.length >= 2) {
      polylines.push({
        id: d.id, xloc: 'bar_time', forceOverlay: false,
        points: d.points.map(pt => ({ x: pt.t * 1000, y: Number.isFinite(pt.price) ? pt.price : null })),
        curved: Boolean(d.curved), closed: Boolean(d.closed),
        color: d.color ?? COLOR_FALLBACK, background: d.bgcolor ?? 'transparent', width: d.width ?? 1, style: d.style ?? 'solid',
      });
    } else if (d.kind === 'linefill' && d.t1 != null && d.t2 != null && d.t3 != null && d.t4 != null && Number.isFinite(d.price1) && Number.isFinite(d.price2) && Number.isFinite(d.price3) && Number.isFinite(d.price4)) {
      linefills.push({
        id: d.id, xloc: 'bar_time', forceOverlay: false, color: d.color ?? COLOR_FALLBACK,
        line1: { id: d.id + '_1', xloc: 'bar_time', forceOverlay: false, x1: d.t1 * 1000, y1: Number(d.price1), x2: d.t2 * 1000, y2: Number(d.price2), extend: 'none', color: 'transparent', width: 0, style: 'solid' },
        line2: { id: d.id + '_2', xloc: 'bar_time', forceOverlay: false, x1: d.t3 * 1000, y1: Number(d.price3), x2: d.t4 * 1000, y2: Number(d.price4), extend: 'none', color: 'transparent', width: 0, style: 'solid' },
      });
    }
  }
  if (!lines.length && !boxes.length && !labels.length && !polylines.length && !linefills.length) return undefined;
  return { barTimes, labels, boxes, lines, ...(polylines.length ? { polylines } : {}), ...(linefills.length ? { linefills } : {}) };
}

function mapInputs(schema: EngineInputMeta[]): CustomScriptInput[] {
  return schema.map(entry => ({
    id: entry.id, name: entry.title || entry.id, type: entry.type, defval: entry.default,
    ...(typeof entry.minval === 'number' && Number.isFinite(entry.minval) ? { minval: entry.minval } : {}),
    ...(typeof entry.maxval === 'number' && Number.isFinite(entry.maxval) ? { maxval: entry.maxval } : {}),
    ...(typeof entry.step === 'number' && Number.isFinite(entry.step) ? { step: entry.step } : {}),
    ...(entry.options ? { options: entry.options } : {}),
    ...(entry.group ? { group: entry.group } : {}),
    ...(entry.inline ? { inline: entry.inline } : {}),
    ...(entry.tooltip ? { tooltip: entry.tooltip } : {}),
    ...(entry.display ? { display: entry.display } : {}),
  }));
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const bars = body.bars;
  if (!Array.isArray(bars) || !bars.length) return NextResponse.json({ error: 'bars must contain at least 1 candle' }, { status: 400 });
  const scriptId = typeof body.scriptId === 'string' ? body.scriptId : undefined;
  const source = typeof body.source === 'string' ? body.source : undefined;
  if (!scriptId && !source) return NextResponse.json({ error: 'scriptId or source required' }, { status: 400 });
  const inputs = body.inputs && typeof body.inputs === 'object' ? body.inputs as Record<string, CustomScriptInputValue> : {};
  try {
    const response = await pineWorkerCall<{ payload: EnginePayload }>('run', {
      scriptId, source,
      bars: bars.map(raw => {
        const candle = raw as Partial<Candle>;
        return {
          t: Math.floor(Number(candle.time ?? 0)),
          o: Number(candle.open ?? (candle as Record<string, number>).o ?? 0),
          h: Number(candle.high ?? (candle as Record<string, number>).h ?? 0),
          l: Number(candle.low ?? (candle as Record<string, number>).l ?? 0),
          c: Number(candle.close ?? (candle as Record<string, number>).c ?? 0),
          v: Number(candle.volume ?? (candle as Record<string, number>).v ?? 0),
        };
      }),
      inputs, symbol: typeof body.symbol === 'string' ? body.symbol : 'SYMBOL', timeframe: typeof body.timeframe === 'string' ? body.timeframe : '',
    });
    const payload = response.payload;
    if (payload.errors?.length) {
      const first = payload.errors[0] as { message?: string; line?: number; col?: number };
      const detail = typeof first === 'string' ? first : first?.message ?? JSON.stringify(first);
      return NextResponse.json({ error: first?.line ? `${detail} (line ${first.line}${first.col ? `:${first.col}` : ''})` : detail }, { status: 400 });
    }
    const overlay = typeof payload.overlay === 'boolean' ? payload.overlay : true;
    const barTimes = bars.map(raw => Math.floor(Number((raw as Partial<Candle>).time ?? 0)));
    const drawings = mapDrawings(payload.drawings, barTimes);
    const result: CustomScriptResult = {
      title: payload.title || scriptId || 'Custom indicator',
      overlay,
      plots: mapPlots(payload, overlay, barTimes),
      inputs: mapInputs(payload.inputsSchema ?? []),
      bars: bars.length,
      ...(drawings ? { drawings } : {}),
    };
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Pine run failed' }, { status: 500 });
  }
}
