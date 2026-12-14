import { NextRequest, NextResponse } from 'next/server';
import type { Candle, CustomScriptInputValue, CustomScriptInput, CustomScriptPlot, CustomScriptPlotPoint, CustomScriptResult } from '@/lib/types';
import { pineWorkerCall } from '@/server/pine-worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type EnginePlotMeta = { id: string; kind: string; title: string; type: string; overlay: boolean; defaultColor?: string | null };
type EngineInputMeta = { id: string; type: string; title: string; default: CustomScriptInputValue; minval?: number | string; maxval?: number | string; step?: number | string; options?: CustomScriptInputValue[]; group?: string; inline?: string; tooltip?: string; display?: string };
type EnginePoint = { t: number; v?: number; color?: string };
type EngineShape = { id: string; t: number; v: number; kind: string; location: string; style: string; size: string | number; offsetPx?: number; offsetBars?: number; char?: string; color?: string };
type EngineFill = { id: string; refs: string[]; color?: string };
type EnginePayload = {
  plots: Record<string, EnginePoint[]>;
  shapes: EngineShape[];
  fills: EngineFill[];
  hlines: { id: string; price: number; color?: string }[];
  bgcolors: ({ id: string; color: string } | { id: string; spans: { t: number; color: string }[] })[];
  plotsMeta: EnginePlotMeta[] | null;
  inputsSchema: EngineInputMeta[];
  title?: string | null;
  overlay?: boolean | null;
  errors: unknown[];
};

// Engine plot types -> fork's CustomScriptPlot.style vocabulary.
const NATIVE_STYLE: Record<string, CustomScriptPlot['style']> = {
  line: 'line', linebr: 'linebr', stepline: 'stepline', steplinebr: 'steplinebr',
  histogram: 'histogram', columns: 'columns', bar: 'bar',
};
const COLOR_FALLBACK = '#2962ff';

function mapPlots(payload: EnginePayload, overlay: boolean): CustomScriptPlot[] {
  const meta = payload.plotsMeta ?? [];
  const plots: CustomScriptPlot[] = [];
  const point = (p: EnginePoint): CustomScriptPlotPoint => ({ time: p.t, value: p.v, ...(p.color ? { color: p.color } : {}) });

  for (const [index, metaEntry] of meta.entries()) {
    const series = payload.plots[metaEntry.id] ?? [];
    const title = metaEntry.title || metaEntry.id;
    const color = metaEntry.defaultColor || COLOR_FALLBACK;
    if (metaEntry.kind === 'hline') {
      const last = series.findLast(p => p.v !== undefined);
      if (last) plots.push({ id: metaEntry.id, title, style: 'hline', color: series[series.length - 1]?.color ?? color, width: 1, forceOverlay: overlay, data: [{ time: last.t, value: last.v }] });
      continue;
    }
    // Raw bgcolor plot: per-bar background color.
    if (metaEntry.kind === 'bgcolor') {
      plots.push({ id: metaEntry.id, title, style: 'background', color: COLOR_FALLBACK, width: 1, forceOverlay: overlay, data: series.map(point) });
      continue;
    }
    // Raw barcolor plot: per-bar candle color.
    if (metaEntry.kind === 'barcolor') {
      plots.push({ id: metaEntry.id, title, style: 'barcolor', color: COLOR_FALLBACK, width: 1, forceOverlay: overlay, data: series.map(point) });
      continue;
    }
    const style = NATIVE_STYLE[metaEntry.type] ?? (metaEntry.type === 'plotcandle' ? 'candle' : metaEntry.type === 'plotshape' || metaEntry.type === 'plotchar' ? 'shape' : metaEntry.type === 'plotarrow' ? 'shape' : 'line');
    const data: CustomScriptPlotPoint[] = series.map(p => {
      const mapped = point(p);
      if (style === 'shape') {
        // plotshape series values are 0/1 booleans; render as markers above bars.
        if (p.v !== undefined && p.v > 0) return { time: p.t, value: undefined, shape: 'circle', location: 'abovebar', color: p.color ?? color };
        return null;
      }
      return mapped;
    }).filter((value): value is CustomScriptPlotPoint => value !== null);
    plots.push({ id: metaEntry.id, title, style, color, autoColor: metaEntry.defaultColor == null, width: 1, forceOverlay: overlay, data });
  }

  // Shapes (shape.new / label.new / table draw calls with explicit coordinates).
  const byId = new Map<string, CustomScriptPlotPoint[]>();
  for (const shape of payload.shapes) {
    const list = byId.get(shape.id) ?? [];
    list.push({ time: shape.t, value: shape.v, shape: shape.char ?? shape.style, location: shape.location, color: shape.color, size: typeof shape.size === 'number' ? shape.size : undefined });
    byId.set(shape.id, list);
  }
  for (const [id, data] of byId) {
    if (!data.length) continue;
    plots.push({ id: 'shape/' + id, title: 'Shape', style: 'shape', color: data[0].color ?? COLOR_FALLBACK, width: 1, forceOverlay: overlay, data });
  }

  // hline() calls without a plot-meta entry.
  payload.hlines.forEach((hline, index) => {
    plots.push({ id: 'hline/' + (hline.id ?? index), title: 'Level', style: 'hline', color: hline.color ?? COLOR_FALLBACK, width: 1, forceOverlay: overlay, data: [{ time: 0, value: hline.price }] });
  });

  // bgcolor()/barcolor() results arriving outside plotsMeta.
  payload.bgcolors.forEach((bg, index) => {
    const id = bg.id ?? 'bg' + index;
    const data = 'color' in bg ? [{ time: 0, color: bg.color }] : bg.spans.map(span => ({ time: span.t, color: span.color }));
    const style: CustomScriptPlot['style'] = meta.some(entry => entry.id === id && entry.kind === 'barcolor') ? 'barcolor' : 'background';
    if (meta.some(entry => entry.id === id)) return;
    plots.push({ id, title: 'Background', style, color: COLOR_FALLBACK, width: 1, forceOverlay: overlay, data });
  });

  // fill() calls: band between two plot ids.
  for (const fill of payload.fills) {
    if (fill.refs.length !== 2) continue;
    const [a, b] = fill.refs;
    const data = (payload.plots[a] ?? []).map(pa => ({ time: pa.t, color: fill.color }));
    plots.push({ id: 'fill/' + fill.id, title: 'Fill', style: 'fill', color: fill.color ?? COLOR_FALLBACK, width: 1, forceOverlay: overlay, plot1: a, plot2: b, fillgaps: true, data });
  }

  // Histogram-first ordering matches TradingView pane stacking.
  return plots.sort((a, b) => (a.style === 'histogram' ? -1 : 0) - (b.style === 'histogram' ? -1 : 0));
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
    const result: CustomScriptResult = {
      title: payload.title || scriptId || 'Custom indicator',
      overlay,
      plots: mapPlots(payload, overlay),
      inputs: mapInputs(payload.inputsSchema ?? []),
      bars: bars.length,
    };
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Pine run failed' }, { status: 500 });
  }
}
