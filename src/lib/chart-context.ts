import type { Candle, ChartSlot, Drawing, Interval } from './types';
import { chartFields } from './layouts';
import { parseDrawings } from './drawings';
import { parseWorkspace } from './validation';
import { DEFAULT_WORKSPACE } from './instruments';
import { randomId } from './uuid';

export type ChartContext = {
  chartId: string; symbol: string; interval: Interval; x: number; y: number;
  time: number | null; price: number | null; lastPrice: number | null; candles: Candle[];
};
export type ChartOrderDraft = { id: string; side: 'buy' | 'sell'; type: 'market' | 'limit' | 'stop'; amount: number; price?: number };
export type ChartTemplateSettings = Omit<ReturnType<typeof chartFields>, 'symbol' | 'interval'>;
export type ChartTemplate = { id: string; name: string; settings: ChartTemplateSettings };

export function chartTemplateSettings(chart: Parameters<typeof chartFields>[0]): ChartTemplateSettings {
  const { symbol: _symbol, interval: _interval, ...settings } = chartFields(chart);
  return settings;
}
export function parseChartTemplates(input: unknown): ChartTemplate[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 20).flatMap(value => {
    if (!value || typeof value.id !== 'string' || typeof value.name !== 'string' || !value.name.trim() || !value.settings || typeof value.settings !== 'object') return [];
    try { return [{ id: value.id.slice(0, 80), name: value.name.trim().slice(0, 80), settings: chartTemplateSettings(parseWorkspace({ ...DEFAULT_WORKSPACE, ...value.settings })) }]; }
    catch { return []; }
  });
}
export function contextualOrderType(side: 'buy' | 'sell', price: number, current: number | null): 'limit' | 'stop' {
  if (current === null) return 'limit';
  return side === 'buy' ? price > current ? 'stop' : 'limit' : price < current ? 'stop' : 'limit';
}
export function copyDrawingPayload(drawing: Drawing): string {
  return JSON.stringify({ type: 'firstchartview-drawings', version: 1, drawings: [drawing] });
}
export function pastedDrawings(text: string, target: { symbol: string; chartId: string; layoutId?: string; time: number; price: number }): Drawing[] {
  const value = JSON.parse(text);
  if (value?.type !== 'firstchartview-drawings' || value.version !== 1) throw new Error('Clipboard does not contain a copied chart drawing. Select a drawing and copy it first.');
  const drawings = parseDrawings(value.drawings), first = drawings[0]?.points[0];
  if (!first) throw new Error('Clipboard does not contain a valid chart drawing.');
  const moved = drawings.map(drawing => ({ ...drawing, id: randomId(), symbol: target.symbol, chartId: target.chartId, layoutId: target.layoutId, locked: false,
    points: drawing.points.map(point => ({ time: point.time + target.time - first.time, price: point.price + target.price - first.price })) }));
  const valid = parseDrawings(moved);
  if (valid.length !== moved.length) throw new Error('The drawing cannot be pasted at this price or time.');
  return valid;
}
