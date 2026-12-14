import type { Candle, CustomScriptLabel, CustomScriptPlot, CustomScriptPlotPoint, CustomScriptResult } from './types';
import type { CustomScriptProjection, ProjectedCustomScriptDrawing } from './customScript-drawings';
import { styleForPlot, withAlpha, type IndicatorStyleMap } from './indicator-style';

export const CUSTOM_SCRIPT_NATIVE_STYLES = new Set(['line', 'linebr', 'stepline', 'steplinebr', 'histogram', 'columns', 'bar', 'candle']);
export function customScriptPlotVisible(plot: CustomScriptPlot) { const display = plot.display ?? 'all'; return display === 'all' || display.includes('pane'); }
export function customScriptPlotStatusVisible(plot: CustomScriptPlot) { const display = plot.display ?? 'all'; return !['background', 'barcolor', 'fill'].includes(plot.style) && (display === 'all' || display.includes('status_line')); }
export function customScriptPlotPrices(result: CustomScriptResult, forced: boolean, candles: Candle[] = []) {
  const bars = new Map(candles.map(c => [c.time, c]));
  return result.plots.filter(plot => !!plot.forceOverlay === forced && customScriptPlotVisible(plot) && !['background', 'barcolor'].includes(plot.style)).flatMap(plot => {
    const prices = (source: CustomScriptPlot) => source.data.flatMap(p => p.value === undefined ? p.high !== undefined && p.low !== undefined ? [p.high, p.low] : [] : [p.value]);
    if (plot.style === 'fill') return [plot.plot1, plot.plot2].flatMap(id => { const source = result.plots.find(p => p.id === id); return source ? prices(source) : []; });
    if (plot.style === 'shape' || plot.style === 'char') return plot.data.flatMap(p => {
      if (p.value === undefined || ['top', 'bottom'].includes(p.location ?? '')) return [];
      const bar = bars.get(p.time);
      return p.location === 'abovebar' ? bar ? [bar.high] : [] : p.location === 'belowbar' ? bar ? [bar.low] : [] : [p.value];
    });
    return [...prices(plot), ...(['area', 'areabr', 'histogram', 'columns'].includes(plot.style) ? [plot.histbase ?? 0] : [])];
  }).filter(Number.isFinite);
}
export function customScriptSeriesData(plot: CustomScriptPlot) {
  // Normal lines/steps bridge na values; the *br variants retain whitespace gaps.
  return ['line', 'stepline'].includes(plot.style) ? plot.data.filter(p => p.value !== undefined) : plot.data;
}
export function projectCustomScriptPlots(result: CustomScriptResult, instanceId: string, projection: (forced: boolean) => CustomScriptProjection | null, instanceStyle?: IndicatorStyleMap): ProjectedCustomScriptDrawing[] {
  const output: ProjectedCustomScriptDrawing[] = [];
  const xy = (p: CustomScriptProjection, point: CustomScriptPlotPoint) => {
    const x = p.x(point.time * 1000, 'bar_time'), y = point.value === undefined ? null : p.y(point.value);
    return x === null || y === null ? null : { x, y };
  };
  for (const plot of result.plots) {
    if (!customScriptPlotVisible(plot) || plot.style === 'barcolor') continue;
    const p = projection(!!plot.forceOverlay); if (!p) continue;
    const override = styleForPlot(instanceStyle, plot.id);
    const overrideColor = override?.color ? withAlpha(override.color, override.opacity) : undefined;
    const width = override?.lineWidth ?? plot.width;
    const position = (suffix: string) => ({ key: instanceId + '/plot/' + plot.id + '/' + suffix, paneTop: p.paneTop, paneHeight: p.paneHeight, width: p.width });
    const path = (suffix: string, points: { x: number; y: number }[], background: string, color = 'transparent', closed = true, gradient?: Extract<ProjectedCustomScriptDrawing, { kind: 'path' }>['gradient']) => {
      if (points.every(at => Number.isFinite(at.x) && Number.isFinite(at.y))) output.push({ ...position(suffix), kind: 'path', object: { background, color, width, style: plot.lineStyle ?? 'solid', closed }, points, gradient });
    };
    if (plot.style === 'shape' || plot.style === 'char' || plot.style === 'circles' || plot.style === 'cross' || plot.style === 'stepline_diamond') {
      for (const [index, point] of plot.data.entries()) {
        if (point.value === undefined) continue;
        const x = p.x(point.time * 1000, 'bar_time'); if (x === null || x < -100 || x > p.width + 100) continue;
        const bar = p.candle(point.time * 1000, 'bar_time'), loc = point.location;
        const y = loc === 'top' ? 16 : loc === 'bottom' ? p.paneHeight - 16 : loc === 'abovebar' ? (bar ? p.y(bar.high) : null) : loc === 'belowbar' ? (bar ? p.y(bar.low) : null) : p.y(point.value);
        if (y === null) continue;
        const shape = plot.style === 'circles' ? 'circle' : plot.style === 'cross' ? 'cross' : plot.style === 'stepline_diamond' ? 'diamond' : (point.shape ?? 'circle').replace(/^shape_/, '').replace(/^shape/, '').replace('arrow_up', 'arrowup').replace('arrow_down', 'arrowdown');
        const resolvedColor = overrideColor ?? point.color ?? plot.color;
        const object: CustomScriptLabel = { id: plot.id + '/' + index, xloc: 'bar_time', forceOverlay: !!plot.forceOverlay, x: point.time * 1000, y: point.value, yloc: 'price', color: plot.style === 'char' ? 'transparent' : resolvedColor, textColor: plot.style === 'char' ? resolvedColor : (overrideColor ?? point.textColor ?? plot.color), text: point.text ?? '', tooltip: '', size: point.size ?? Math.max(3, width * 2), style: 'style_' + shape, textAlign: 'center', fontFamily: 'inherit', bold: false, italic: false };
        output.push({ ...position('marker-' + index), kind: 'label', object, point: { x, y: y + (loc === 'abovebar' ? -12 : loc === 'belowbar' ? 12 : 0) } });
      }
      if (plot.style !== 'stepline_diamond') {
        if (plot.join) {
          const points = plot.data.map(at => xy(p, at)).filter((at): at is { x: number; y: number } => at !== null);
          if (points.length > 1) path('joined', points, 'transparent', overrideColor ?? plot.color, false);
        }
        continue;
      }
    }
    if (plot.style === 'background') {
      for (const [index, point] of plot.data.entries()) {
        if (!point.color || point.color === 'transparent') continue;
        const times = result.drawings?.barTimes ?? [], step = times.length > 1 ? times[1] - times[0] : 60;
        const x = p.x(point.time * 1000, 'bar_time'), next = p.x((point.time + step) * 1000, 'bar_time');
        if (x === null || next === null || next < 0 || x > p.width) continue;
        const half = Math.abs(next - x) / 2;
        path('background-' + index, [{ x: x - half, y: 0 }, { x: x + half, y: 0 }, { x: x + half, y: p.paneHeight }, { x: x - half, y: p.paneHeight }], point.color);
      }
    } else if (plot.style === 'hline') {
      const point = plot.data.findLast(at => at.value !== undefined), y = point?.value === undefined ? null : p.y(point.value);
      if (y !== null) path('level', [{ x: 0, y }, { x: p.width, y }], 'transparent', overrideColor ?? point?.color ?? plot.color, false);
    } else if (plot.style === 'fill') {
      const a = result.plots.find(at => at.id === plot.plot1), b = result.plots.find(at => at.id === plot.plot2);
      if (!a || !b) continue;
      const values = (source: CustomScriptPlot) => new Map(source.data.map(at => [at.time, at]));
      const am = values(a), bm = values(b);
      let previous: { a: { x: number; y: number }; b: { x: number; y: number }; point: CustomScriptPlotPoint } | null = null;
      for (const [index, point] of plot.data.entries()) {
        if (point.color === undefined && point.topValue === undefined) { previous = null; continue; }
        const ap = am.get(point.time), bp = bm.get(point.time);
        const av = ap && xy(p, ap), bv = bp && xy(p, bp);
        if (!av || !bv) { if (!plot.fillgaps) previous = null; continue; }
        if (previous && av.x >= -100 && previous.a.x <= p.width + 100) {
          const top = point.topValue === undefined ? null : p.y(point.topValue), bottom = point.bottomValue === undefined ? null : p.y(point.bottomValue);
          path('fill-' + index, [previous.a, av, bv, previous.b], point.color ?? plot.color, 'transparent', true, plot.gradient && top !== null && bottom !== null ? { top, bottom, topColor: point.topColor ?? 'transparent', bottomColor: point.bottomColor ?? 'transparent' } : undefined);
        }
        previous = { a: av, b: bv, point };
      }
    } else if (['area', 'areabr', 'stepline_diamond'].includes(plot.style)) {
      const baseline = p.y(plot.histbase ?? 0);
      let previous: { x: number; y: number } | null = null;
      for (const [index, point] of plot.data.entries()) {
        const at = xy(p, point);
        if (!at) { if (plot.style === 'areabr') previous = null; continue; }
        if (previous && at.x >= -100 && previous.x <= p.width + 100) {
          if (plot.style === 'stepline_diamond') path('step-' + index, [previous, { x: at.x, y: previous.y }, at], 'transparent', point.color ?? plot.color, false);
          else if (baseline !== null) {
            path('area-' + index, [previous, at, { x: at.x, y: baseline }, { x: previous.x, y: baseline }], point.color ?? plot.color);
            path('outline-' + index, [previous, at], 'transparent', point.color ?? plot.color, false);
          }
        }
        previous = at;
      }
    }
  }
  return output;
}
