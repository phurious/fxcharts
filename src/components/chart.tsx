'use client';

import { forwardRef, memo, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { intervalMinutes, isSecondsInterval } from '@/lib/timeframes';
import {
  AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineType,
  LineStyle, createChart, createSeriesMarkers, type ISeriesMarkersPluginApi, type AutoscaleInfo, type IChartApi, type IPriceLine, type ISeriesApi, type Logical, type SeriesType, type UTCTimestamp,
} from 'lightweight-charts';
import { bollinger, closes, ema, macd, rsi, sma } from '@/lib/indicators';
import { resolveIndicatorSettings } from '@/lib/indicator-settings';
import { DEFAULT_INDICATOR_COLOR, styleForPlot, withAlpha, type IndicatorStyleMap } from '@/lib/indicator-style';
import type { IndicatorInputs } from '@/lib/types';
import type { Anchor, Candle, ChartType, CursorMode, Drawing, DrawingStyle, DrawingType, Indicator, PaperAccount, PublicTrade, Tool } from '@/lib/types';
import { DRAWING_SPECS, drawingVisible, newDrawing, parseDrawings, positionMetrics, snapPrice } from '@/lib/drawings';
import { candlesInRange, cursorRectangle, drawingCalculations } from '@/lib/drawing-math';
import { LEGACY_DRAWINGS } from '@/lib/drawing-geometry';
import { AdvancedDrawing } from './advanced-drawing';
import { candleAtTime } from '@/lib/chart-sync';
import { compact, formatPrice, formatInstrumentPrice, instrumentMinMove, instrumentPrecision } from '@/lib/instruments';
import { candleDisplayData, PRICE_CHART_TYPES, PROFILE_CHART_TYPES } from '@/lib/chart-styles';
import { AdvancedChartSeries } from './advanced-chart-series';
import type { ProfileBar } from '@/lib/chart-profiles';
import { OhlcCustomSeries } from './ohlc-custom-series';
import { chartTime, chartTimestamp, marketTimestamp } from '@/lib/chart-time';
import { REFERENCE_CROSSHAIR } from '@/lib/reference-market';
import { MAX_PATH_POINTS, moveDrawingAnchor, samePixels, simplifyStroke, translateDrawing } from '@/lib/drawing-interaction';
import { primitiveHitPath } from '@/lib/drawing-hit-path';
import { coordinateLogical, logicalCoordinate } from '@/lib/chart-coordinates';
import { historyBuffer } from '@/lib/history-pager';
import { candleCountdown } from '@/lib/candle-countdown';
import { CandleCountdownPrimitive } from './candle-countdown-primitive';
import { CursorAnchorGuide } from './cursor-anchor-guide';
import type { VhatkarResult } from '@/lib/vhatkar';
import { VhatkarOverlay, type VhatkarProjection } from './vhatkar-overlay';
import { CustomScriptDrawingOverlay } from './customScript-drawing-overlay';
import { CustomScriptFillPrimitive } from './customScript-fill-primitive';
import { customScriptDrawingTime, customScriptTimeLogical, projectCustomScriptDrawingData, type ProjectedCustomScriptDrawing } from '@/lib/customScript-drawings';
import { CUSTOM_SCRIPT_NATIVE_STYLES, customScriptPlotVisible, customScriptSeriesData, projectCustomScriptPlots } from '@/lib/customScript-visuals';
import { strategyMarkers, type StrategyChartResult } from '@/lib/strategy-markers';

export type ChartHandle = { fit: () => void; range: (days: number | null) => void; goToDate: (time: number) => boolean; autoScale: (enabled: boolean) => void; screenshot: () => Promise<void>; captureImage: (maxWidth?:number) => Promise<string|null>; syncCrosshair: (time: number | null) => void; zoom: (factor: number) => void; cancelDrawing: () => void; finishDrawing: () => void; focusDrawing: (drawing: Drawing) => void };
type Props = {
  candles: Candle[]; symbol: string; interval: string; chartType: ChartType; indicators: Indicator[];
  indicatorSettings?: IndicatorInputs;
  chartStyleSettings?: import('@/lib/types').ChartStyleSettings;
  profileData?: ProfileBar[];
  trades?: PublicTrade[];
  strategyResults?: StrategyChartResult[];
  emptyMessage?: string;
  customPlots?: { instanceId: string; result: import('@/lib/types').CustomScriptResult }[];
  indicatorStyles?: IndicatorStyleMap;
  showVolume: boolean; showGrid: boolean; drawings: Drawing[]; tool: Tool;
  selected: string | null; onSelect: (id: string | null) => void;
  onDrawings: (drawings: Drawing[]) => void; onComplete: () => void;
  onCrosshair: (candle: Candle | null) => void;
  onDataReady?: () => void;
  onCrosshairTime?: (time: number | null) => void;
  magnet?: boolean; drawingsLocked?: boolean; drawingsHidden?: boolean;
  reservedTopSpace?: number;
  volumeOverlay?: boolean; timezone?: 'UTC' | 'Asia/Kolkata'; referenceGold?: boolean; referenceTetherGold?: boolean;
  magnetMode?: 'off' | 'weak' | 'strong'; drawingDefaults?: DrawingStyle;
  onEditDrawing?: (id: string) => void; onError?: (message: string) => void;
  cursorMode?: CursorMode; snapToIndicators?: boolean; theme?: 'light' | 'dark'; indicatorsHidden?: boolean; positionsHidden?: boolean;
  chartId?: string; layoutId?: string; drawingSync?: 'symbol' | 'chart';
  valuesOnLongPress?: boolean;
  paneHeights?: Record<string, number>;
  activePaneOwnerKeys?: string[];
  onPaneHeightsChange?: (heights: Record<string, number>) => void;
  onSubpaneHostsChange?: (hosts: Record<string, HTMLElement>) => void;
  dataWindowActive?: boolean;
  dataWindowSticky?: boolean;
  onDataWindowChange?: (state: { active: boolean; sticky: boolean; point?: { x: number; y: number } }) => void;
  onDataWindowMove?: (point: { x: number; y: number }) => void;
  replaySelecting?: boolean; onReplaySelect?: (time: number) => void;
  onNeedHistory?: () => Promise<unknown>;
  candleCountdown?: boolean;
  candleCloseAt?: number;
  onContextMenu?: (point: { x: number; y: number; time: number | null; price: number | null }) => void;
  lockedCursorTime?: number | null;
  paperAccount?: PaperAccount;
  vhatkarResult?: VhatkarResult | null; vhatkarSideways?: boolean; vhatkarTradeZones?: boolean;
  /** Internal: resolved palette mirror for data-effect closures (set in TradingChart). */
  __palette?: ChartPalette;
};
export type ChartTheme = 'light' | 'dark';
type ChartPalette = {
  background: string; text: string; grid: string; border: string; separator: string; separatorHover: string;
  crosshair: string; crosshairLabel: string; up: string; down: string; blue: string;
  volumeUp: string; volumeDown: string; macdUp: string; macdDown: string;
  rsiBand: string; macdSignal: string; sma: string; bb: string; rsi: string;
};
const LIGHT_PALETTE: ChartPalette = {
  background: '#ffffff', text: '#131722', grid: '#c4c9cf', border: '#e8ebf0', separator: '#e5e7eb', separatorHover: '#c9d5f5',
  crosshair: '#92979d', crosshairLabel: '#131722', up: '#089981', down: '#f23645', blue: '#2962ff',
  volumeUp: '#04998166', volumeDown: '#f2364566', macdUp: '#26a69a99', macdDown: '#ef535099',
  rsiBand: '#b7a9ce', macdSignal: '#e5a529', sma: '#d9a126', bb: '#9970d9', rsi: '#8b5cf6',
};
const DARK_PALETTE: ChartPalette = {
  background: '#131722', text: '#d1d4dc', grid: '#31353f', border: '#2a2e39', separator: '#2a2e39', separatorHover: '#363a45',
  crosshair: '#7580a2', crosshairLabel: '#131722', up: '#26a69a', down: '#ef5350', blue: '#2962ff',
  volumeUp: '#26a69a80', volumeDown: '#ef535080', macdUp: '#26a69a99', macdDown: '#ef535099',
  rsiBand: '#5d6069', macdSignal: '#e5a529', sma: '#d9a126', bb: '#9970d9', rsi: '#8b5cf6',
};
export const chartPalette = (theme?: ChartTheme) => theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
type Projected = { drawing: Drawing; points: { x: number; y: number }[] };
type SeriesEntry = { series: ISeriesApi<SeriesType>; kind: string };
const DrawingObject = memo(function DrawingObject({ item, renderer }: {
  item: Projected; renderer: { current: (item: Projected) => React.ReactNode };
  selected: boolean; editable: boolean; eraser: boolean; replaySelecting: boolean; width: number; height: number; candles: Candle[]; interval: string;
}) { return renderer.current(item); });

export const TradingChart = memo(forwardRef<ChartHandle, Props>(function TradingChart(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const indicatorSvg = useRef<SVGSVGElement>(null);
  const customScriptSvg = useRef<SVGSVGElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const main = useRef<ISeriesApi<SeriesType> | null>(null);
  const tradeMarkers = useRef<ISeriesMarkersPluginApi<import('lightweight-charts').Time> | null>(null);
  const entries = useRef<SeriesEntry[]>([]);
  const customScriptAnchors = useRef(new Map<string, { pane: number; series: ISeriesApi<'Line'>; overlaySeries: ISeriesApi<'Line'> }>());
  const [customScriptDrawings, setCustomScriptDrawings] = useState<ProjectedCustomScriptDrawing[]>([]);
  const customScriptFills = useRef(new Map<number, CustomScriptFillPrimitive>());
  const latest = useRef(props);
  latest.current = props;
  latest.current.__palette = chartPalette(props.theme);
  const markers = useMemo(() => props.indicatorsHidden ? [] : strategyMarkers(props.strategyResults ?? [], props.candles), [props.strategyResults, props.candles, props.indicatorsHidden]);
  const latestMarkers = useRef(markers); latestMarkers.current = markers;
  const pending = useRef<Anchor[]>([]);
  const dragging = useRef<{ drawing: Drawing; index: number | null; start: Anchor | null } | null>(null);
  const draft = useRef<Drawing | null>(null);
  const brush = useRef<Drawing | null>(null);
  const brushPixels = useRef<{ x: number; y: number }[]>([]);
  const preview = useRef<Drawing | null>(null);
  const drawingPointer = useRef<{ x: number; y: number } | null>(null);
  const [cursorPoint, setCursorPoint] = useState<{ x: number; y: number } | null>(null);
  const placement = useRef<{ tool: DrawingType | 'ruler'; origin: Anchor; points: Anchor[]; x: number; y: number; moved: boolean } | null>(null);
  const projectionCache = useRef(new Map<string, Projected>());
  const paintCount = useRef(0);
  const renderer = useRef<(item: Projected) => React.ReactNode>(() => null);
  const candleMap = useMemo(() => new Map(props.candles.map(c => [c.time, c])), [props.candles]);
  const calculations = useMemo(() => drawingCalculations(props.candles), [props.candles]);
  const lookup = useRef(candleMap); lookup.current = candleMap;
  const zoomStart = useRef<Anchor | null>(null);
  const temporary = useRef<Drawing | null>(null);
  const capture = useRef<number | null>(null);
  const initialized = useRef(false);
  const renderedFirst = useRef<number | null>(null);
  const applyingData = useRef(false);
  const frame = useRef<number | null>(null);
  const syncing = useRef(false);
  const incomingTime = useRef<number | null | undefined>(undefined);
  const margin = useRef<number | null>(null);
  const syncAutofitRef = useRef<(() => void) | null>(null);
  const autofitPaneRef = useRef<((paneIndex: number) => void) | null>(null);
  const referencePinPending = useRef(false);
  const historyInteractionUntil = useRef(0);
  const historyDemand = useRef(false);
  const historyRequest = useRef<Promise<unknown> | null>(null);
  const countdown = useRef<CandleCountdownPrimitive | null>(null);
  const countdownText = useRef<HTMLSpanElement>(null);
  const lastPriceLabel = useRef<{ time: number; price: number; color: string } | null>(null);
  const clipId = `pane-clip-${useId().replaceAll(':', '-')}`;
  const [projected, setProjected] = useState<Projected[]>([]);
  const [ghost, setGhost] = useState<Projected | null>(null);
  const [temporaryShape, setTemporaryShape] = useState<Projected | null>(null);
  const [size, setSize] = useState({ width: 0, outerWidth: 0, height: 0, mainHeight: 0 });
  const [volumeBadge, setVolumeBadge] = useState<{ y: number; value: string } | null>(null);
  const [vhatkarProjection, setVhatkarProjection] = useState<VhatkarProjection | null>(null);
  const vhatkarProjectionKey = useRef<{ result: VhatkarResult; key: string } | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number; trail: { x: number; y: number }[] } | null>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paneHeightsRef = useRef<Map<string, number>>(new Map(Object.entries(props.paneHeights ?? {})));
  const dataWindowStateRef = useRef<{ active: boolean; sticky: boolean }>({ active: Boolean(props.dataWindowActive), sticky: Boolean(props.dataWindowSticky) });
  dataWindowStateRef.current = { active: Boolean(props.dataWindowActive), sticky: Boolean(props.dataWindowSticky) };
  const [replayCursor, setReplayCursor] = useState<{ x: number; time: number } | null>(null);
  const [lockedCursorX, setLockedCursorX] = useState<number | null>(null);
  const toChartTime = (time: number) => chartTimestamp(time, latest.current.timezone) as UTCTimestamp;

  const labelTime = (time: number) => { const utc = marketTimestamp(time,latest.current.timezone); return toChartTime(lookup.current.get(utc)?.sourceTime ?? utc); };

  function reportCrosshair(candle: Candle | null, origin: 'pointer' | 'linked') {
    const element = container.current?.parentElement;
    if (element) { element.dataset.crosshairTime = candle ? String(candle.sourceEndTime ?? candle.sourceTime ?? candle.time) : ''; element.dataset.crosshairOrigin = candle ? origin : 'none'; }
    latest.current.onCrosshair(candle);
  }
  function syncCrosshair(time: number | null) {
    incomingTime.current = time;
    if (!chart.current || !main.current) return;
    const candle = time === null ? null : (latest.current.candles.find(c => time >= (c.sourceTime ?? c.time) && time <= (c.sourceEndTime ?? c.time)) ?? candleAtTime(latest.current.candles, time));
    syncing.current = true;
    try {
      if (candle) chart.current.setCrosshairPosition(candle.close, toChartTime(candle.time), main.current);
      else chart.current.clearCrosshairPosition();
      reportCrosshair(candle, 'linked');
    } finally { syncing.current = false; }
  }

  function project(drawing: Drawing): Projected | null {
    const api = chart.current, series = main.current;
    if (!api || !series) return null;
    const data = latest.current.candles;
    if (!data.length) return null;
    const timeScale = api.timeScale();
    // Interpolate timestamp anchors between bars so drawings retain their position
    // when moving to a timeframe whose bars do not contain the exact anchor time.
    function xAt(time: number) {
      let low = 0, high = data.length;
      while (low < high) { const mid = (low + high) >>> 1; if (data[mid].time < time) low = mid + 1; else high = mid; }
      const before = data[Math.max(0, low - 1)], after = data[Math.min(data.length - 1, low)];
      const step = intervalMinutes(latest.current.interval) * 60;
      const logical = low === 0 ? (time - data[0].time) / step : low === data.length ? data.length - 1 + (time - data.at(-1)!.time) / step : low - 1 + (time - before.time) / (after.time - before.time);
      return logicalCoordinate(timeScale, logical);
    }
    const points = drawing.points.map(p => ({ x: xAt(p.time), y: series.priceToCoordinate(p.price) }));
    if (points.some(p => p.x === null || p.y === null)) return null;
    return { drawing, points: points as { x: number; y: number }[] };
  }
  function redraw() {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const api = chart.current;
      if (!api || !container.current) return;
      updateCountdown();
      syncAutofitRef.current?.();
      if (container.current.parentElement) container.current.parentElement.dataset.overlayFrame = String(++paintCount.current);
      const visible = api.timeScale().getVisibleLogicalRange();
      if (container.current.parentElement && visible) { container.current.parentElement.dataset.visibleFrom = String(visible.from); container.current.parentElement.dataset.visibleTo = String(visible.to); container.current.parentElement.dataset.plotWidth = String(api.timeScale().width()); }
      const paneHeight = api.panes()[0]?.getHeight() ?? container.current.clientHeight;
      const paneRoot = container.current.closest<HTMLElement>('.chart-pane');
      if (paneRoot && paneHeight > 0) {
        const nextPane0 = `${Math.round(paneHeight)}px`;
        if (paneRoot.style.getPropertyValue('--pane0-height') !== nextPane0) {
          paneRoot.style.setProperty('--pane0-height', nextPane0);
        }
      }
      const top = latest.current.referenceGold && !latest.current.vhatkarTradeZones ? 0 : .04;
      if (margin.current !== top) { margin.current = top; api.priceScale('right').applyOptions({ scaleMargins: { top, bottom: latest.current.referenceGold ? 0 : .04 } }); }
      const volume = entries.current.find(e => e.kind === 'volume')?.series;
      const last = latest.current.candles.at(-1);
      const lockedTime = latest.current.lockedCursorTime;
      const pin = lockedTime != null && last ? project({ id: '__cursor', symbol: latest.current.symbol, type: 'vertical', color: chartPalette(latest.current.theme).crosshair, points: [{ time: lockedTime, price: last.close }] })?.points[0].x ?? null : null;
      setLockedCursorX(current => current === pin ? current : pin);
      const y = last && volume && latest.current.volumeOverlay !== false ? volume.priceToCoordinate(last.volume) : null;
      const badge = y !== null && last ? { y, value: last.volume >= 1000000 ? compact(last.volume) : last.volume >= 1000 ? `${(last.volume / 1000).toFixed(last.volume >= 10000 ? 2 : 1)}K` : last.volume.toFixed(0) } : null;
      setVolumeBadge(old => old?.y === badge?.y && old?.value === badge?.value ? old : badge);
      const dimensions = { width: api.timeScale().width(), outerWidth: container.current.clientWidth, height: container.current.clientHeight, mainHeight: api.panes()[0]?.getHeight() ?? container.current.clientHeight };
      setSize(old => Object.keys(dimensions).every(key => old[key as keyof typeof old] === dimensions[key as keyof typeof dimensions]) ? old : dimensions);
      const chartTimes = latest.current.candles.map(c => c.time), step = intervalMinutes(latest.current.interval) * 60;
      const paneList = api.panes(), paneOffsets = paneList.map((_, index) => paneList.slice(0, index).reduce((sum, pane) => sum + pane.getHeight(), 0) + index);
      const customScriptProjection = (latest.current.customPlots ?? []).flatMap(script => {
        const data = script.result.drawings, anchors = customScriptAnchors.current.get(script.instanceId);
        if (!data || !anchors) return [];
        const projection = (forceOverlay: boolean) => {
          const index = forceOverlay ? 0 : anchors.pane, series = index === 0 ? main.current ?? anchors.overlaySeries : anchors.series;
          if (!paneList[index]) return null;
          const timeOf = (value: number | null, xloc: import('@/lib/types').CustomScriptXLoc) => customScriptDrawingTime(value, xloc, data.barTimes, step);
          return {
            width: dimensions.width, paneTop: paneOffsets[index], paneHeight: paneList[index].getHeight(),
            x: (value: number | null, xloc: import('@/lib/types').CustomScriptXLoc) => { const time = timeOf(value, xloc), logical = time === null || !Number.isFinite(time) ? null : customScriptTimeLogical(time, chartTimes, step); return logical === null || !Number.isSafeInteger(Math.floor(logical)) ? null : logicalCoordinate(api.timeScale(), logical); },
            y: (price: number) => series.priceToCoordinate(price),
            candle: (value: number | null, xloc: import('@/lib/types').CustomScriptXLoc) => { const time = timeOf(value, xloc); return time === null ? undefined : lookup.current.get(time); },
          };
        };
        const instStyle = latest.current.indicatorStyles?.[script.instanceId] as unknown as IndicatorStyleMap | undefined;
        return [...projectCustomScriptPlots(script.result, script.instanceId, projection, instStyle), ...projectCustomScriptDrawingData(data, script.instanceId, projection)].map(item => item.kind === 'path' && item.object.closed && (item.gradient || item.object.background !== 'transparent') ? { ...item, object: { ...item.object, canvasFill: true } } : item);
      });
      for (const [pane, primitive] of customScriptFills.current) primitive.update(latest.current.indicatorsHidden ? [] : customScriptProjection.filter((item): item is Extract<ProjectedCustomScriptDrawing, { kind: 'path' }> => item.kind === 'path' && item.object.canvasFill === true && item.paneTop === paneOffsets[pane]));
      setCustomScriptDrawings(previous => previous.length === customScriptProjection.length && previous.every((old, i) => {
        const next = customScriptProjection[i];
        if (old.object !== next.object || old.key !== next.key || old.paneTop !== next.paneTop || old.paneHeight !== next.paneHeight || old.width !== next.width) return false;
        if ((old.kind === 'label' || old.kind === 'table') && (next.kind === 'label' || next.kind === 'table')) return old.point.x === next.point.x && old.point.y === next.point.y;
        if (old.kind === 'path' && next.kind === 'path') return old.points.length === next.points.length && old.points.every((p, index) => p.x === next.points[index].x && p.y === next.points[index].y);
        if ((old.kind === 'line' || old.kind === 'box') && (next.kind === 'line' || next.kind === 'box')) return old.a.x === next.a.x && old.a.y === next.a.y && old.b.x === next.b.x && old.b.y === next.b.y;
        return false;
      }) ? previous : customScriptProjection);
      const result = latest.current.vhatkarResult, series = main.current;
      if (result && series && visible) {
        const data = latest.current.candles;
        const key = `${visible.from}:${visible.to}:${dimensions.width}:${dimensions.mainHeight}:${series.priceToCoordinate(data[0]?.low ?? 0)}:${series.priceToCoordinate(data.at(-1)?.high ?? 1)}`;
        if (vhatkarProjectionKey.current?.result !== result || vhatkarProjectionKey.current.key !== key) {
          vhatkarProjectionKey.current = { result, key };
          const xs = [...result.bars.map(b => logicalCoordinate(api.timeScale(), b.index)), logicalCoordinate(api.timeScale(), result.bars.length)];
          const labelXs = new Map(result.levels.flatMap(l => l.labelIndex === null ? [] : [[l.labelIndex, logicalCoordinate(api.timeScale(), l.labelIndex)] as const]));
          const prices = result.bars.flatMap(b => [b.pivot, b.pivotHigh, b.pivotLow, b.stop, ...b.targets]).concat(result.levels.map(l => l.price));
          const ys = new Map(prices.filter((v): v is number => v !== null).map(v => [v, series.priceToCoordinate(v)]));
          setVhatkarProjection({ xs, labelXs, ys, width: dimensions.width, height: dimensions.mainHeight, from: visible.from, to: visible.to });
        }
      }
      const cache = new Map<string, Projected>();
      const items = latest.current.drawings.filter(d => drawingVisible(d, latest.current)).flatMap(d => {
        const next = project(draft.current?.id === d.id ? draft.current : d); if (!next) return [];
        const old = projectionCache.current.get(d.id);
        const item = old?.drawing === next.drawing && samePixels(old.points, next.points) ? old : next;
        cache.set(d.id, item); return [item];
      });
      projectionCache.current = cache;
      setProjected(old => old.length === items.length && old.every((item, i) => item === items[i]) ? old : items);
      const temp = temporary.current ? project(temporary.current) : null;
      setTemporaryShape(old => old?.drawing === temp?.drawing && (!old || !temp || samePixels(old.points, temp.points)) ? old : temp);
      if (brush.current) {
        const points = simplifyStroke(brush.current.points, brushPixels.current);
        setGhost(project({ ...brush.current, points }));
      } else setGhost(preview.current ? project(preview.current) : null);
      const cursor = drawingPointer.current;
      setCursorPoint(old => old?.x === cursor?.x && old?.y === cursor?.y ? old : cursor);
      if (referencePinPending.current) {
        referencePinPending.current = false;
        requestAnimationFrame(() => {
          if (chart.current !== api || !main.current) return;
          const bar = candleAtTime(latest.current.candles, REFERENCE_CROSSHAIR.time);
          if (!bar) return;
          syncing.current = true;
          api.setCrosshairPosition(REFERENCE_CROSSHAIR.price, toChartTime(bar.time), main.current);
          reportCrosshair(bar, 'linked'); syncing.current = false;
        });
      }
    });
  }
  function previewDrawing(drawing: Drawing | null) { preview.current = drawing ? { ...drawing, geometryVersion: 2 } : null; redraw(); }
  function previewAt(point: Anchor) {
    const p = latest.current, type = p.tool === 'ruler' ? 'measure' : p.tool;
    if (type === 'cursor' || type === 'zoom-select' || ['brush', 'highlighter'].includes(type)) return;
    const spec = DRAWING_SPECS[type];
    if (!pending.current.length && spec.points !== 1) { previewDrawing(null); return; }
    const points = [...pending.current, point]; while (points.length < spec.points) points.push(point);
    const drawing: Drawing = { id: 'ghost', symbol: p.symbol, type, color: p.drawingDefaults?.color ?? '#2962ff', points, style: p.drawingDefaults, ...(spec.text ? { text: spec.name } : {}) };
    if (type === 'bars-pattern' && points.length >= 2) drawing.samples = candlesInRange(p.candles, points[0].time, points[1].time).slice(0, 128);
    previewDrawing(drawing);
  }
  function anchor(x: number, y: number): Anchor | null {
    const api = chart.current, series = main.current;
    if (!api || !series || y > (api.panes()[0]?.getHeight() ?? 0)) return null;
    const logical = coordinateLogical(api.timeScale(), x), price = series.coordinateToPrice(y), data = latest.current.candles;
    if (logical === null || price === null || price <= 0 || !data.length || x < 0 || x > api.timeScale().width()) return null;
    const index = Math.floor(logical), before = data[index], after = data[index + 1], step = intervalMinutes(latest.current.interval) * 60;
    const time = before && after ? before.time + (after.time - before.time) * (logical - index) : logical < 0 ? data[0].time + logical * step : data.at(-1)!.time + (logical - data.length + 1) * step;
    const freehand = ['brush', 'highlighter', 'zoom-select'].includes(latest.current.tool);
    // Future-space anchors must remain in future space even with magnets on.
    const candle = logical >= -.5 && logical < data.length - .5 ? data[Math.round(logical)] ?? candleAtTime(data, time) : null;
    const mode = latest.current.magnetMode ?? (latest.current.magnet ? 'strong' : 'off');
    const snapped = snapPrice(price, candle, freehand ? 'off' : mode, value => Math.abs((series.priceToCoordinate(value) ?? y + 100) - y));
    if (!freehand && mode !== 'off' && candle && latest.current.snapToIndicators) {
      const values = entries.current.filter(e => ['SMA', 'EMA', 'bb-middle', 'bb-upper', 'bb-lower'].includes(e.kind)).flatMap(({ series }) => { const data = series.dataByIndex(Math.round(logical)); return data && 'value' in data ? [data.value] : []; });
      const prices = [...(candle ? [candle.open, candle.high, candle.low, candle.close] : []), ...values].filter(value => value > 0);
      const nearest = prices.sort((a, b) => Math.abs((series.priceToCoordinate(a) ?? -100) - y) - Math.abs((series.priceToCoordinate(b) ?? -100) - y))[0];
      if (nearest !== undefined && (mode === 'strong' || Math.abs((series.priceToCoordinate(nearest) ?? -100) - y) <= 8)) return { time: candle?.time ?? time, price: nearest };
    }
    return { time: !freehand && mode !== 'off' && (mode === 'strong' || snapped !== price) ? candle?.time ?? time : time, price: snapped };
  }
  function contextPoint(clientX: number, clientY: number) {
    const api = chart.current, series = main.current, rect = container.current?.getBoundingClientRect(), data = latest.current.candles;
    if (!api || !series || !rect || !data.length) return null;
    const x = clientX - rect.left, y = clientY - rect.top;
    if (x < 0 || x > api.timeScale().width() || y < 0 || y > (api.panes()[0]?.getHeight() ?? 0)) return null;
    const price = series.coordinateToPrice(y), logical = coordinateLogical(api.timeScale(), x);
    if (price === null || !Number.isFinite(price) || price <= 0 || logical === null) return null;
    const index = Math.round(logical), candle = data[index], step = intervalMinutes(latest.current.interval) * 60;
    const time = candle?.sourceTime ?? candle?.time ?? (index < 0 ? data[0].time + index * step : data.at(-1)!.time + (index - data.length + 1) * step);
    return { time, price };
  }
  function cancelDrawing() {
    pending.current = []; placement.current = null; brush.current = null; brushPixels.current = []; preview.current = null; drawingPointer.current = null; zoomStart.current = null; temporary.current = null; draft.current = null; dragging.current = null;
    if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
    if (dataWindowStateRef.current.active && !dataWindowStateRef.current.sticky) latest.current.onDataWindowChange?.({ active: false, sticky: false });
    if (capture.current !== null && container.current?.hasPointerCapture(capture.current)) container.current.releasePointerCapture(capture.current);
    capture.current = null; setGhost(null); setTemporaryShape(null); redraw();
  }
  function commitDrawing(type: DrawingType, points: Anchor[]) {
    const p = latest.current;
    const drawing = newDrawing(type, points, p.symbol, p.drawingDefaults);
    const spec = DRAWING_SPECS[type];
    if (spec.data) {
      const bars = candlesInRange(p.candles, points[0].time, spec.data === 'anchor' ? Infinity : points[1].time);
      if (!bars.length || type === 'regression' && bars.length < 2) throw new Error('Select a range containing loaded candles');
      if ((type === 'anchored-vwap' || type.includes('volume-profile')) && !bars.some(c => c.volume > 0)) throw new Error('This range has no volume data');
      if (spec.data === 'copy') { if (bars.length > 128) throw new Error('Bars pattern supports up to 128 source bars'); drawing.samples = bars.map(c => ({ ...c })); }
    }
    if (p.drawingSync === 'chart' && p.chartId) { drawing.chartId = p.chartId; drawing.layoutId = p.layoutId ?? 'unnamed'; }
    p.onDrawings(parseDrawings([...p.drawings, drawing])); p.onSelect(drawing.id);
    pending.current = []; preview.current = null; setGhost(null); p.onComplete();
    if (['table', 'image', 'linked-post', 'idea', 'price-note', 'callout', 'comment', 'pin', 'signpost'].includes(type)) p.onEditDrawing?.(drawing.id);
  }
  function finishDrawing() {
    const tool = latest.current.tool;
    if (tool === 'cursor' || tool === 'ruler' || tool === 'zoom-select' || DRAWING_SPECS[tool].placement !== 'path') return;
    try { commitDrawing(tool, pending.current); } catch (error) { latest.current.onError?.(error instanceof Error ? error.message : 'Cannot finish path'); }
  }
  function applyStrategyMarkers() {
    tradeMarkers.current?.setMarkers(latestMarkers.current.map(marker => ({ ...marker, time: toChartTime(Number(marker.time)) })));
  }
  function applyData() {
    const data = latest.current.candles;
    if (!main.current || !chart.current || !data.length) return;
    applyingData.current = true;
    try {
      // Capture the user's current view at commit time, including any dragging
      // since the request began. Use the actual engine timeline (CustomScript plots and
      // price bars can add their own timestamps), rather than a candle count.
      const scale = chart.current.timeScale();
      const previousRange = initialized.current ? scale.getVisibleLogicalRange() : null;
      const extendingHistory = renderedFirst.current !== null && data[0].time < renderedFirst.current;
      const anchorTime = previousRange && extendingHistory ? scale.coordinateToTime(scale.width() / 2) ?? toChartTime(renderedFirst.current!) : null;
      const anchorIndex = anchorTime === null ? null : scale.timeToIndex(anchorTime, true);
      const close = closes(data);
      const inputs = resolveIndicatorSettings(latest.current.indicatorSettings);
      const bb = latest.current.indicators.includes('BB') ? bollinger(close, inputs.BB.period, inputs.BB.multiplier) : null;
      const m = latest.current.indicators.includes('MACD') ? macd(close, inputs.MACD.fast, inputs.MACD.slow, inputs.MACD.signal) : null;
      for (const { series, kind } of entries.current) {
        const line = (values: { time: number; value: number }[]) => values.map(p => ({ ...p, time: toChartTime(p.time) }));
        switch (kind) {
          case 'main': {
            const kind = latest.current.chartType;
            const ohlc = ['bars', 'candles', 'hollow-candles', 'volume-candles', 'hlc-area', 'high-low', 'heikin-ashi', ...PRICE_CHART_TYPES, ...PROFILE_CHART_TYPES].includes(kind);
            const display = PROFILE_CHART_TYPES.includes(kind) ? latest.current.profileData ?? data : ohlc ? candleDisplayData(data, kind) : data;
            const tickPoints = kind === 'ticks' ? (() => {
              const out: { time: UTCTimestamp; value: number }[] = [];
              for (const trade of latest.current.trades ?? []) {
                if (!(trade.price > 0) || !Number.isFinite(trade.time)) continue;
                const t = toChartTime(trade.time / 1000);
                if (out.length && t <= out[out.length - 1].time) {
                  if (t === out[out.length - 1].time) out[out.length - 1].value = trade.price;
                  continue;
                }
                out.push({ time: t, value: trade.price });
              }
              return out;
            })() : null;
            const values = tickPoints ?? (ohlc ? display.map(c => ({ ...c, time: toChartTime(c.time) })) : kind === 'columns' ? data.map(c => ({ time: toChartTime(c.time), value: c.close, color: c.close >= c.open ? latest.current.__palette!.up : latest.current.__palette!.down })) : line(close));
            if (kind === 'baseline') series.applyOptions({ baseValue: { type: 'price', price: data[0].close } });
            if (container.current) { container.current.dataset.mainSeriesType = series.seriesType(); container.current.dataset.mainSeriesClose = String(display.at(-1)!.close); }
            if(container.current) container.current.dataset.profileCells=String((latest.current.profileData??[]).reduce((sum,c)=>sum+(c.footprint?.length??c.profile?.cells.length??0),0));
            const future = latest.current.referenceGold ? Array.from({ length: latest.current.interval === '5' ? 274 : 49 }, (_, i) => ({ time: toChartTime(data.at(-1)!.time + (i + 1) * intervalMinutes(latest.current.interval) * 60) })) : [];
            const colors = new Map<number, string>();
            if (!latest.current.indicatorsHidden) for (const script of latest.current.customPlots ?? []) for (const plot of script.result.plots) if (plot.style === 'barcolor' && customScriptPlotVisible(plot)) for (const point of plot.data) if (point.color && point.color !== 'transparent') colors.set(point.time, point.color);
            const last = display.at(-1)!;
            const direction = kind === 'baseline' ? last.close >= data[0].close : kind === 'hollow-candles' ? last.close >= (display.at(-2)?.close ?? last.open) : last.close >= last.open;
            const color = kind === 'ticks' ? latest.current.__palette!.blue : ohlc ? colors.get(last.time) ?? (direction ? latest.current.__palette!.up : latest.current.__palette!.down) : ['baseline', 'columns'].includes(kind) ? direction ? latest.current.__palette!.up : latest.current.__palette!.down : latest.current.__palette!.blue;
            lastPriceLabel.current = { time: data.at(-1)!.sourceTime ?? data.at(-1)!.time, price: last.close, color };
            updateCountdown();
            if (kind === 'ticks') {
              series.setData(tickPoints as { time: UTCTimestamp; value: number }[]);
              if (container.current) container.current.dataset.mainSeriesClose = String(tickPoints?.at(-1)?.value ?? last.close);
              break;
            }
            series.setData([...values.map(point => { const color = colors.get(marketTimestamp(Number(point.time), latest.current.timezone)); return color ? { ...point, color, wickColor: color, borderColor: color } : point; }), ...future]); break;
          }
          case 'volume': series.setData(data.map(c => ({ time: toChartTime(c.time), value: c.volume, color: c.close >= c.open ? latest.current.__palette!.volumeUp : latest.current.__palette!.volumeDown }))); break;
          case 'SMA': series.setData(line(sma(close, inputs.SMA.period))); break;
          case 'EMA': series.setData(line(ema(close, inputs.EMA.period))); break;
          case 'bb-middle': series.setData(line(bb!.middle)); break;
          case 'bb-upper': series.setData(line(bb!.upper)); break;
          case 'bb-lower': series.setData(line(bb!.lower)); break;
          case 'RSI': series.setData(line(rsi(close, inputs.RSI.period))); break;
          case 'macd-line': series.setData(line(m!.line)); break;
          case 'macd-signal': series.setData(line(m!.signal)); break;
          case 'macd-histogram': {
            const histStyle = latest.current.indicatorStyles?.['MACD:hist'];
            const histColor = histStyle?.color ? withAlpha(histStyle.color, histStyle.opacity) : undefined;
            series.setData(m!.histogram.map(p => ({ ...p, time: toChartTime(p.time), color: histColor ?? (p.value >= 0 ? latest.current.__palette!.macdUp : latest.current.__palette!.macdDown) })));
            break;
          }
          default: {
            for (const script of latest.current.customPlots ?? []) {
              const plot = script.result.plots.find(plot => kind === 'customScript/' + script.instanceId + '/' + plot.id);
              if (plot) {
                // Conditional Pine colors (e.g. MACD histogram green/red) arrive as
                // per-point colors; a Style-tab color override must beat them only
                // where the engine set none, so keep per-point colors and let the
                // override fill in the rest.
                const override = styleForPlot(latest.current.indicatorStyles?.[script.instanceId] as unknown as IndicatorStyleMap | undefined, plot.id);
                const overrideColorable = !(plot.autoColor ?? false);
                series.setData(customScriptSeriesData(plot).map(point => {
                  if (!point.color) return { ...point, ...(overrideColorable && override?.color ? { color: override.color } : {}) , time: toChartTime(point.time) };
                  return { ...point, time: toChartTime(point.time) };
                }));
              }
            }
          }
        }
      }
      const anchorSeed = [{ time: toChartTime(data[0].time), value: data[0].close }];
      for (const script of latest.current.customPlots ?? []) {
        const anchors = customScriptAnchors.current.get(script.instanceId);
        if (!anchors) continue;
        anchors.series.applyOptions({ visible: !latest.current.indicatorsHidden });
        anchors.series.setData(anchorSeed);
        if (anchors.overlaySeries !== anchors.series) {
          anchors.overlaySeries.applyOptions({ visible: !latest.current.indicatorsHidden });
          anchors.overlaySeries.setData(anchorSeed);
        }
      }
      if (previousRange && anchorTime !== null && anchorIndex !== null) {
        const nextIndex = scale.timeToIndex(anchorTime, true);
        if (nextIndex !== null) scale.setVisibleLogicalRange({ from: previousRange.from + nextIndex - anchorIndex, to: previousRange.to + nextIndex - anchorIndex });
      }
      renderedFirst.current = data[0].time;
      if (!initialized.current) {
        const capacity = Math.max(20, Math.floor(chart.current.timeScale().width() || (container.current?.clientWidth ?? 300) - 76));
        const referenceSpan = latest.current.interval === '5' ? 937 : 173;
        const referenceFuture = latest.current.interval === '5' ? 274 : 49;
        const span = Math.min(capacity, referenceSpan), future = Math.floor(referenceFuture * span / referenceSpan);
        // A desktop screenshot span can exceed the mobile scale's minimum bar
        // spacing; keep the same history/future proportion rather than hiding all
        // candles beyond the left edge of a narrow viewport.
        const tetherSpan = Math.min(capacity, Math.max(30, Math.round(84 * 60 / intervalMinutes(latest.current.interval)))), tetherFuture = Math.max(3, Math.round(tetherSpan * .085));
        chart.current.timeScale().setVisibleLogicalRange(latest.current.chartType === 'volume-footprint' ? { from: Math.max(0,data.length-Math.max(2,Math.floor(chart.current.timeScale().width()/100))),to:data.length+.3 } : latest.current.referenceTetherGold ? { from: data.length - (tetherSpan - tetherFuture), to: data.length + tetherFuture } : latest.current.referenceGold ? { from: data.length - (span - future), to: data.length + future } : { from: Math.max(0, data.length - 160), to: data.length + 6 });
        if (latest.current.referenceGold) {
          incomingTime.current = undefined;
          if (!latest.current.vhatkarTradeZones) {
            chart.current.priceScale('right').applyOptions({ scaleMargins: { top: 0, bottom: 0 } });
            chart.current.priceScale('right').setVisibleRange(latest.current.interval === '5' ? { from: 3487.5, to: 3825 } : { from: 3502, to: 3577 });
          }
          referencePinPending.current = latest.current.interval === '1';
        }
        initialized.current = true;
      }
      if (incomingTime.current !== undefined) syncCrosshair(incomingTime.current);
    } finally { applyingData.current = false; }
    redraw();
    latest.current.onDataReady?.();
    requestHistory();
  }

  function requestHistory(range = chart.current?.timeScale().getVisibleLogicalRange()) {
    if (!range || !initialized.current || applyingData.current || !historyDemand.current && Date.now() >= historyInteractionUntil.current) return;
    historyDemand.current = range.from <= historyBuffer(range);
    if (historyDemand.current && !historyRequest.current && latest.current.onNeedHistory) {
      const api = chart.current, task = latest.current.onNeedHistory();
      historyRequest.current = task;
      void task.then(result => {
        if (historyRequest.current !== task) return;
        historyRequest.current = null;
        if (result) requestAnimationFrame(() => { if (chart.current === api) requestHistory(); });
      }, () => { if (historyRequest.current === task) historyRequest.current = null; });
    }
  }

  function updateCountdown() {
    const label = lastPriceLabel.current;
    const text = latest.current.candleCountdown && label ? candleCountdown(label.time, latest.current.interval, Date.now(), latest.current.candleCloseAt) : null;
    countdown.current?.update(text && label ? { ...label, text } : null);
    const y = countdown.current?.coordinate();
    if (container.current?.parentElement) {
      container.current.parentElement.dataset.candleCountdown = text ?? '';
      container.current.parentElement.dataset.countdownY = y == null ? '' : String(y);
    }
    if (countdownText.current) { countdownText.current.textContent = text ?? ''; countdownText.current.hidden = !text; }
  }
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const wake = () => {
      if (timer) clearInterval(timer);
      timer = undefined; updateCountdown();
      if (props.candleCountdown && document.visibilityState !== 'hidden') timer = setInterval(updateCountdown, 1000);
    };
    wake(); document.addEventListener('visibilitychange', wake); window.addEventListener('pageshow', wake);
    return () => { if (timer) clearInterval(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('pageshow', wake); };
  }, [props.candleCountdown, props.symbol, props.interval]);

  const indicatorKey = props.indicators.join(',');
  const preservedView = useRef<{ context: string; range: import('lightweight-charts').LogicalRange | null } | null>(null);
  const viewContext = JSON.stringify([props.symbol, props.interval, props.chartType, props.timezone, props.referenceGold, props.referenceTetherGold, props.chartStyleSettings]);
  const palette = chartPalette(props.theme);
  const indicatorInputsKey = JSON.stringify(props.indicatorSettings ?? {});
  const chartSettingsKey = JSON.stringify(props.chartStyleSettings ?? {});
  const indicatorStylesKey = JSON.stringify(props.indicatorStyles ?? {});
  const incomingPaneHeightsKey = JSON.stringify(props.paneHeights ?? {});
  const activeOwnersKey = JSON.stringify(props.activePaneOwnerKeys ?? []);
  useEffect(() => {
    if (!props.paneHeights) return;
    for (const [k, v] of Object.entries(props.paneHeights)) {
      if (Number.isFinite(v) && v >= 28) paneHeightsRef.current.set(k, v);
    }
  }, [incomingPaneHeightsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!props.activePaneOwnerKeys) return;
    const keep = new Set(props.activePaneOwnerKeys);
    for (const key of [...paneHeightsRef.current.keys()]) {
      if (!keep.has(key)) paneHeightsRef.current.delete(key);
    }
  }, [activeOwnersKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const customScriptKey = JSON.stringify([indicatorStylesKey, (props.customPlots ?? []).map(script => [script.instanceId, script.result.overlay, script.result.plots.map(plot => [plot.id, plot.style, plot.color, plot.width, plot.display, plot.forceOverlay, plot.histbase, plot.trackprice, plot.lineStyle])])]);
  useEffect(() => {
    if (!container.current) return;
    initialized.current = false;
    renderedFirst.current = null;
    historyInteractionUntil.current = 0;
    historyDemand.current = false;
    historyRequest.current = null;
    margin.current = null;
    projectionCache.current.clear();
    vhatkarProjectionKey.current = null;
    const api = createChart(container.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: palette.background }, textColor: palette.text, fontFamily: '-apple-system, system-ui, "Trebuchet MS", Roboto, Ubuntu, sans-serif', fontSize: 13, attributionLogo: false, panes: { separatorColor: palette.separator, separatorHoverColor: palette.separatorHover, enableResize: true } },
      grid: { vertLines: { color: palette.grid, style: LineStyle.SparseDotted, visible: props.showGrid }, horzLines: { color: palette.grid, style: LineStyle.SparseDotted, visible: props.showGrid } },
      rightPriceScale: { borderColor: palette.border, minimumWidth: 76, scaleMargins: { top: 0.04, bottom: 0.04 } },
      overlayPriceScales: { scaleMargins: { top: 0.05, bottom: 0.05 } },
      timeScale: { borderColor: palette.border, timeVisible: props.interval !== '1440', secondsVisible: isSecondsInterval(props.interval) || props.chartType === 'ticks', rightOffset: 6, barSpacing: 7, minBarSpacing: 1, tickMarkMaxCharacterLength: isSecondsInterval(props.interval) || props.chartType === 'ticks' ? 8 : 5, ...(props.interval !== '1440' ? { tickMarkFormatter: (time: unknown, type: number) => typeof time === 'number' ? type <= 2 ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric' }).format(new Date(labelTime(time) * 1000)) : chartTime(labelTime(time), 'UTC', false, isSecondsInterval(props.interval) || props.chartType === 'ticks') : '' } : {}) },
      localization: { timeFormatter: (time: unknown) => typeof time === 'number' ? chartTime(labelTime(time), 'UTC', true, isSecondsInterval(props.interval) || props.chartType === 'ticks') : '' },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: palette.crosshair, style: LineStyle.Dashed, labelBackgroundColor: palette.crosshairLabel }, horzLine: { color: palette.crosshair, style: LineStyle.Dashed, labelBackgroundColor: palette.crosshairLabel } },
    });
    chart.current = api;
    const base = ['kagi', 'point-figure', ...PROFILE_CHART_TYPES].includes(props.chartType)
      ? api.addCustomSeries(new AdvancedChartSeries(props.chartType as 'kagi'|'point-figure'|'volume-footprint'|'tpo'|'session-volume-profile'))
      : ['volume-candles', 'hlc-area', 'high-low'].includes(props.chartType)
      ? api.addCustomSeries(new OhlcCustomSeries(props.chartType as 'volume-candles' | 'hlc-area' | 'high-low'))
      : props.chartType === 'bars' ? api.addSeries(BarSeries, { upColor: palette.up, downColor: palette.down, thinBars: true })
      : ['candles', 'hollow-candles', 'heikin-ashi', 'renko', 'line-break', 'range'].includes(props.chartType) ? api.addSeries(CandlestickSeries, { upColor: palette.up, downColor: palette.down, borderVisible: props.chartType === 'hollow-candles', wickUpColor: palette.up, wickDownColor: palette.down, priceLineStyle: LineStyle.SparseDotted })
      : props.chartType === 'columns' ? api.addSeries(HistogramSeries, { color: palette.blue })
      : props.chartType === 'baseline' ? api.addSeries(BaselineSeries, { baseValue: { type: 'price', price: props.candles[0]?.close ?? 0 }, topLineColor: palette.up, bottomLineColor: palette.down, topFillColor1: palette.up + '33', topFillColor2: palette.up + '08', bottomFillColor1: palette.down + '08', bottomFillColor2: palette.down + '33' })
      : props.chartType === 'area' ? api.addSeries(AreaSeries, { lineColor: palette.blue, topColor: palette.blue + '38', bottomColor: palette.blue + '02', lineWidth: 2 })
      : api.addSeries(LineSeries, { color: palette.blue, lineWidth: props.chartType === 'ticks' ? 1 : 2, pointMarkersVisible: props.chartType === 'line-markers' || props.chartType === 'ticks', pointMarkersRadius: props.chartType === 'ticks' ? 1.5 : 3, lineType: props.chartType === 'step-line' ? LineType.WithSteps : LineType.Simple });
    const symbolPrecision = instrumentPrecision(props.symbol, props.candles.at(-1)?.close);
    const symbolMinMove = instrumentMinMove(props.symbol);
    const symbolPriceFormat = { type: 'custom' as const, formatter: (price: number) => formatInstrumentPrice(props.symbol, price), minMove: symbolMinMove };
    base.applyOptions({ priceFormat: symbolPriceFormat });
    main.current = base;
    tradeMarkers.current = createSeriesMarkers(base, [], { autoScale: false, zOrder: 'top' });
    countdown.current = new CandleCountdownPrimitive(); base.attachPrimitive(countdown.current);
    base.applyOptions({ autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
      const info = original(), p = latest.current, range = api.timeScale().getVisibleLogicalRange(), result = p.vhatkarResult;
      if (!info?.priceRange || !range || !result || p.indicatorsHidden) return info;
      const visible = result.bars.slice(Math.max(0, Math.floor(range.from)), Math.ceil(range.to) + 1);
      const recent = p.vhatkarTradeZones ? visible : result.bars.slice(-3).filter(b => b.index >= range.from && b.index <= range.to);
      const values = visible.map(b => b.pivot).concat(recent.flatMap(b => [b.stop, ...b.targets, ...(p.vhatkarSideways ? [b.pivotHigh, b.pivotLow] : [])]), result.levels.filter(l => l.startIndex <= range.to).map(l => l.price)).filter((v): v is number => v !== null && Number.isFinite(v));
      return values.length ? { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue, ...values), maxValue: Math.max(info.priceRange.maxValue, ...values) } } : info;
    } });
    entries.current = [{ series: base as ISeriesApi<SeriesType>, kind: 'main' }];
    function addLine(kind: string, color: string, pane = 0, dashed = false, customPrecision?: number, lineWidth: 1 | 2 | 3 | 4 = 1) {
      const pf = pane === 0
        ? symbolPriceFormat
        : customPrecision && customPrecision > 2
          ? { type: 'price' as const, precision: customPrecision, minMove: Number((10 ** -customPrecision).toFixed(customPrecision)) }
          : undefined;
      const series = api.addSeries(LineSeries, { color, lineWidth, lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, ...(pf ? { priceFormat: pf } : {}) }, pane);
      entries.current.push({ series: series as ISeriesApi<SeriesType>, kind });
      return series;
    }
    let pane = 1;
    const paneKeys: string[] = [];
    if (props.showVolume) {
      const overlay = props.volumeOverlay !== false;
      if (!overlay) paneKeys.push('volume');
      const volume = api.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false, ...(overlay ? { priceScaleId: 'volume-overlay' } : {}) }, overlay ? 0 : pane++);
      volume.priceScale().applyOptions({ scaleMargins: overlay ? { top: props.referenceGold && props.interval === '5' ? .83 : .78, bottom: 0 } : { top: .05, bottom: 0 } });
      entries.current.push({ series: volume as ISeriesApi<SeriesType>, kind: 'volume' });
    }
    for (const indicator of props.indicators) {
      const style = props.indicatorStyles?.[indicator];
      const styledColor = (fallback: string) => style?.color ? withAlpha(style.color, style.opacity) : fallback;
      const styledWidth = Math.max(1, Math.min(4, style?.lineWidth ?? 1)) as 1 | 2 | 3 | 4;
      if (indicator === 'SMA') addLine('SMA', styledColor(palette.sma), 0, false, undefined, styledWidth);
      if (indicator === 'EMA') addLine('EMA', styledColor(palette.blue), 0, false, undefined, styledWidth);
      if (indicator === 'BB') {
        const bandStyle = props.indicatorStyles?.['BB:bands'];
        const bandColor = bandStyle?.color ? withAlpha(bandStyle.color, bandStyle.opacity) : styledColor(palette.bb);
        const bandWidth = Math.max(1, Math.min(4, bandStyle?.lineWidth ?? styledWidth)) as 1 | 2 | 3 | 4;
        addLine('bb-middle', styledColor(palette.bb), 0, true, undefined, styledWidth);
        addLine('bb-upper', bandColor, 0, false, undefined, bandWidth);
        addLine('bb-lower', bandColor, 0, false, undefined, bandWidth);
      }
      if (indicator === 'RSI') {
        paneKeys.push('tech:RSI');
        const series = addLine('RSI', styledColor(palette.rsi), pane++, false, undefined, styledWidth);
        series.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.05, bottom: 0.05 } });
        series.createPriceLine({ price: 70, color: palette.rsiBand, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
        series.createPriceLine({ price: 30, color: palette.rsiBand, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
      }
      if (indicator === 'MACD') {
        paneKeys.push('tech:MACD');
        const macdPrec = Math.max(2, symbolPrecision >= 4 ? symbolPrecision + 1 : symbolPrecision);
        const macdFormat = { type: 'price' as const, precision: macdPrec, minMove: Number((10 ** -macdPrec).toFixed(macdPrec)) };
        const histStyle = props.indicatorStyles?.['MACD:hist'];
        const sigStyle = props.indicatorStyles?.['MACD:signal'];
        const sigColor = sigStyle?.color ? withAlpha(sigStyle.color, sigStyle.opacity) : palette.macdSignal;
        const sigWidth = Math.max(1, Math.min(4, sigStyle?.lineWidth ?? 1)) as 1 | 2 | 3 | 4;
        const histogram = api.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: macdFormat, ...(histStyle?.color ? { color: withAlpha(histStyle.color, histStyle.opacity) } : {}) }, pane);
        histogram.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.05, bottom: 0.05 } });
        entries.current.push({ series: histogram as ISeriesApi<SeriesType>, kind: 'macd-histogram' });
        addLine('macd-line', styledColor(palette.blue), pane, false, macdPrec, styledWidth);
        addLine('macd-signal', sigColor, pane++, false, macdPrec, sigWidth);
      }
    }
    customScriptAnchors.current.clear();
    customScriptFills.current.clear();
    const makeAnchorAutoscale = (instanceId: string, includeLocal: boolean, includeForced: boolean) => (): AutoscaleInfo | null => {
      if (latest.current.indicatorsHidden) return null;
      const liveScript = (latest.current.customPlots ?? []).find(s => s.instanceId === instanceId);
      const data = latest.current.candles;
      const range = api.timeScale().getVisibleLogicalRange();
      if (!liveScript || !data.length || !range) return null;
      const fromIdx = Math.max(0, Math.floor(range.from));
      const toIdx = Math.min(data.length - 1, Math.ceil(range.to));
      if (fromIdx > toIdx) return null;
      const minTime = data[fromIdx].time;
      const maxTime = data[toIdx].time;
      const matchesScope = (plot: import('@/lib/types').CustomScriptPlot) =>
        Boolean(plot.forceOverlay) ? includeForced : includeLocal;
      const nonNativePlots = liveScript.result.plots.filter(
        plot => matchesScope(plot) &&
          !CUSTOM_SCRIPT_NATIVE_STYLES.has(plot.style) &&
          customScriptPlotVisible(plot) &&
          !['background', 'barcolor', 'fill', 'hline'].includes(plot.style),
      );
      const hasAnyDataPlot = liveScript.result.plots.some(
        plot => matchesScope(plot) &&
          customScriptPlotVisible(plot) &&
          !['background', 'barcolor', 'fill', 'hline'].includes(plot.style) &&
          !((plot.style === 'shape' || plot.style === 'char') && plot.data.every(pt => pt.location !== 'absolute')),
      );
      const plotsToScale = nonNativePlots.length > 0
        ? nonNativePlots
        : !hasAnyDataPlot
          ? liveScript.result.plots.filter(plot => matchesScope(plot) && plot.style === 'hline' && customScriptPlotVisible(plot))
          : [];
      let minVal = Infinity;
      let maxVal = -Infinity;
      for (const plot of plotsToScale) {
        if ((plot.style === 'shape' || plot.style === 'char') && plot.data.some(pt => pt.location && pt.location !== 'absolute')) continue;
        for (const pt of plot.data) {
          if (plot.style !== 'hline' && (pt.time < minTime || pt.time > maxTime)) continue;
          if (pt.value !== undefined && Number.isFinite(pt.value)) {
            if (pt.value < minVal) minVal = pt.value;
            if (pt.value > maxVal) maxVal = pt.value;
          } else if (pt.high !== undefined && pt.low !== undefined && Number.isFinite(pt.high) && Number.isFinite(pt.low)) {
            if (pt.low < minVal) minVal = pt.low;
            if (pt.high > maxVal) maxVal = pt.high;
          }
        }
        if (['area', 'areabr'].includes(plot.style) && Number.isFinite(plot.histbase ?? 0)) {
          const hb = plot.histbase ?? 0;
          if (hb < minVal) minVal = hb;
          if (hb > maxVal) maxVal = hb;
        }
      }
      if (!hasAnyDataPlot && !liveScript.result.overlay && includeLocal && liveScript.result.drawings) {
        const minMs = minTime * 1000, maxMs = maxTime * 1000;
        for (const ln of liveScript.result.drawings.lines) {
          if (!ln.forceOverlay && ln.x1 !== null && ln.x2 !== null && ln.y1 !== null && ln.y2 !== null && Math.max(ln.x1, ln.x2) >= minMs && Math.min(ln.x1, ln.x2) <= maxMs) {
            minVal = Math.min(minVal, ln.y1, ln.y2);
            maxVal = Math.max(maxVal, ln.y1, ln.y2);
          }
        }
        for (const bx of liveScript.result.drawings.boxes) {
          if (!bx.forceOverlay && bx.left !== null && bx.right !== null && bx.top !== null && bx.bottom !== null && Math.max(bx.left, bx.right) >= minMs && Math.min(bx.left, bx.right) <= maxMs) {
            minVal = Math.min(minVal, bx.top, bx.bottom);
            maxVal = Math.max(maxVal, bx.top, bx.bottom);
          }
        }
      }
      return minVal <= maxVal && Number.isFinite(minVal) && Number.isFinite(maxVal)
        ? { priceRange: { minValue: minVal, maxValue: maxVal } }
        : null;
    };
    for (const script of props.customPlots ?? []) {
      const instanceStyle = props.indicatorStyles?.[script.instanceId];
      if (!script.result.overlay) paneKeys.push('script:' + script.instanceId);
      const targetPane = script.result.overlay ? 0 : pane++;
      let subMaxAbs = 0;
      if (targetPane > 0) {
        for (const plot of script.result.plots) {
          if (plot.forceOverlay || !customScriptPlotVisible(plot) || ['background', 'barcolor', 'fill', 'hline', 'shape', 'char'].includes(plot.style)) continue;
          for (const pt of plot.data) {
            const v = Math.abs(pt.value ?? pt.close ?? 0);
            if (Number.isFinite(v) && v > subMaxAbs) subMaxAbs = v;
          }
        }
      }
      const subPrec = targetPane > 0
        ? subMaxAbs > 0 && subMaxAbs < 1
          ? Math.min(8, Math.max(5, symbolPrecision, Math.ceil(-Math.log10(subMaxAbs)) + 2))
          : subMaxAbs > 0 && subMaxAbs < 10
            ? 3
            : 2
        : symbolPrecision;
      const scriptSubPriceFormat = { type: 'price' as const, precision: subPrec, minMove: Number((10 ** -subPrec).toFixed(subPrec)) };
      // Create real visible plot series BEFORE invisible anchor series so zOrder 0
      // on subpanes belongs to an actual data plot with the oscillator's precision.
      for (const plot of script.result.plots) {
        if (!CUSTOM_SCRIPT_NATIVE_STYLES.has(plot.style) || !customScriptPlotVisible(plot)) continue;
        const plotPane = plot.forceOverlay ? 0 : targetPane;
        // Per-plot style override (Style tab): color/opacity/lineType/lineWidth;
        // falls back to the plot's script-declared color.
        const override = styleForPlot(instanceStyle, plot.id);
        const baseColor = override?.color ?? plot.color ?? DEFAULT_INDICATOR_COLOR;
        const color = override?.opacity != null ? withAlpha(baseColor, override.opacity) : baseColor;
        const plotPriceFormat = plotPane === 0 ? symbolPriceFormat : scriptSubPriceFormat;
        const options = { color, lastValueVisible: false, priceLineVisible: plot.trackprice === true, visible: !props.indicatorsHidden, priceFormat: plotPriceFormat };
        const width = (override?.lineWidth ?? plot.width ?? 1) as 1 | 2 | 3 | 4;
        const lineTypeOverride = override?.lineType ?? (plot.style.startsWith('step') ? 'step' : 'line');
        const series = plot.style === 'histogram' || plot.style === 'columns' || lineTypeOverride === 'histogram' ? api.addSeries(HistogramSeries, { ...options, base: plot.histbase ?? 0 }, plotPane)
          : plot.style === 'bar' ? api.addSeries(BarSeries, { ...options, upColor: color, downColor: color }, plotPane)
          : plot.style === 'candle' ? api.addSeries(CandlestickSeries, { ...options, upColor: color, downColor: color, wickUpColor: color, wickDownColor: color, borderUpColor: color, borderDownColor: color }, plotPane)
          : api.addSeries(LineSeries, { ...options, crosshairMarkerVisible: false, pointMarkersVisible: false, lineWidth: width, lineType: lineTypeOverride === 'step' ? LineType.WithSteps : LineType.Simple, lineStyle: plot.lineStyle?.includes('dashed') ? LineStyle.Dashed : plot.lineStyle?.includes('dotted') ? LineStyle.Dotted : LineStyle.Solid }, plotPane);
        if (plotPane > 0) {
          series.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.05, bottom: 0.05 } });
        }
        entries.current.push({ series: series as ISeriesApi<SeriesType>, kind: 'customScript/' + script.instanceId + '/' + plot.id });
      }
      const baseAnchorOptions = { color: 'transparent', lineVisible: false, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, visible: !props.indicatorsHidden };
      const anchor = api.addSeries(LineSeries, { ...baseAnchorOptions, priceFormat: targetPane === 0 ? symbolPriceFormat : scriptSubPriceFormat, autoscaleInfoProvider: makeAnchorAutoscale(script.instanceId, true, targetPane === 0) }, targetPane);
      if (targetPane > 0) anchor.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.05, bottom: 0.05 } });
      const overlayAnchor = targetPane === 0 ? anchor : api.addSeries(LineSeries, { ...baseAnchorOptions, priceFormat: symbolPriceFormat, autoscaleInfoProvider: makeAnchorAutoscale(script.instanceId, false, true) }, 0);
      customScriptAnchors.current.set(script.instanceId, { pane: targetPane, series: anchor, overlaySeries: overlayAnchor });
      for (const [index, series] of [[targetPane, anchor], [0, overlayAnchor]] as const) if (!customScriptFills.current.has(index)) { const primitive = new CustomScriptFillPrimitive(); series.attachPrimitive(primitive); customScriptFills.current.set(index, primitive); }
    }
    const allPanes = api.panes();
    if (allPanes.length > 1 && paneKeys.length === allPanes.length - 1) {
      const containerH = container.current.clientHeight || 600;
      const availH = Math.max(200, containerH - 26 - paneKeys.length);
      const defaultSubH = Math.round(Math.max(96, Math.min(140, availH * 0.17)));
      const rawSubHeights = paneKeys.map(key => {
        const saved = paneHeightsRef.current.get(key) ?? props.paneHeights?.[key];
        return saved && Number.isFinite(saved) && saved >= 36 ? saved : defaultSubH;
      });
      const minMainH = Math.max(185, Math.round(availH * 0.36));
      const sumSub = rawSubHeights.reduce((a, b) => a + b, 0);
      const factor = sumSub > availH - minMainH && sumSub > 0 ? Math.max(0.2, (availH - minMainH) / sumSub) : 1;
      const finalSubHeights = rawSubHeights.map(h => Math.max(36, Math.round(h * factor)));
      const mainH = Math.max(minMainH, availH - finalSubHeights.reduce((a, b) => a + b, 0));
      allPanes[0].setStretchFactor(mainH);
      for (let i = 0; i < finalSubHeights.length; i++) {
        allPanes[i + 1].setStretchFactor(finalSubHeights[i]);
        if (!paneHeightsRef.current.has(paneKeys[i])) paneHeightsRef.current.set(paneKeys[i], finalSubHeights[i]);
      }
      api.applyOptions({});
    }
    const snapshotLivePaneHeights = (emitChange: boolean): boolean => {
      const livePanes = api.panes();
      if (livePanes.length <= 1 || !container.current || container.current.clientHeight < 120) return false;
      let changed = false;
      for (let i = 0; i < paneKeys.length && i + 1 < livePanes.length; i++) {
        const h = Math.round(livePanes[i + 1].getHeight());
        if (Number.isFinite(h) && h >= 28) {
          const prev = paneHeightsRef.current.get(paneKeys[i]);
          if (prev === undefined || Math.abs(prev - h) >= 2) {
            paneHeightsRef.current.set(paneKeys[i], h);
            changed = true;
          }
        }
      }
      if (emitChange && changed && latest.current.onPaneHeightsChange) {
        latest.current.onPaneHeightsChange(Object.fromEntries(paneHeightsRef.current));
      }
      return changed;
    };
    const subpaneHosts: Record<string, HTMLElement> = {};
    const paneAutofitBtns: Record<number, HTMLButtonElement> = {};
    let emittedHosts: Record<string, HTMLElement> = {};
    const resolvePlotCell = (row: HTMLElement | null): HTMLElement | null => {
      if (!row || !row.children.length) return null;
      const cells = [...row.children] as HTMLElement[];
      let widest = cells[0];
      for (let c = 1; c < cells.length; c++) {
        if (cells[c].offsetWidth > widest.offsetWidth) widest = cells[c];
      }
      if (widest.offsetWidth > 0) return widest;
      return cells.length >= 3 ? cells[1] : cells[0];
    };
    const getPaneIsAuto = (paneObj: ReturnType<IChartApi['panes']>[number]): boolean => {
      try {
        return paneObj.priceScale('right').options().autoScale !== false;
      } catch {
        const s0 = paneObj.getSeries()[0];
        return s0 ? s0.priceScale().options().autoScale !== false : true;
      }
    };
    const syncPaneAutofitStates = () => {
      const livePanes = api.panes();
      for (let p = 0; p < livePanes.length; p++) {
        const btn = paneAutofitBtns[p];
        if (!btn) continue;
        const isAuto = getPaneIsAuto(livePanes[p]);
        const autoAttr = isAuto ? 'true' : 'false';
        const manualAttr = isAuto ? 'false' : 'true';
        if (btn.dataset.autofit !== autoAttr) {
          btn.dataset.autofit = autoAttr;
          btn.setAttribute('aria-pressed', autoAttr);
        }
        if (btn.dataset.manualScale !== manualAttr) btn.dataset.manualScale = manualAttr;
      }
    };
    syncAutofitRef.current = syncPaneAutofitStates;
    const autofitPane = (paneIndex: number) => {
      const livePanes = api.panes();
      const targetPane = livePanes[paneIndex];
      if (!targetPane) return;
      if (paneIndex === 0) {
        const data = latest.current.candles;
        const vis = api.timeScale().getVisibleLogicalRange();
        if (data.length && vis && (vis.to < 0 || vis.from > data.length - 1)) {
          const span = Math.max(30, Math.round(vis.to - vis.from) || 120);
          api.timeScale().setVisibleLogicalRange({ from: Math.max(-0.5, data.length - span), to: data.length + 6 });
        }
      }
      const isVolPane = paneIndex > 0 && paneKeys[paneIndex - 1] === 'volume';
      const defaultMargins = paneIndex === 0
        ? { top: latest.current.referenceGold && !latest.current.vhatkarTradeZones ? 0 : 0.04, bottom: latest.current.referenceGold ? 0 : 0.04 }
        : isVolPane
          ? { top: 0.05, bottom: 0 }
          : { top: 0.05, bottom: 0.05 };
      try {
        const rightScale = targetPane.priceScale('right');
        rightScale.setAutoScale(false);
        rightScale.applyOptions({ autoScale: true, scaleMargins: defaultMargins });
      } catch { /* overlay-only pane */ }
      for (const s of targetPane.getSeries()) {
        const ps = s.priceScale();
        ps.setAutoScale(false);
        ps.setAutoScale(true);
      }
      syncPaneAutofitStates();
      redraw();
      requestAnimationFrame(() => {
        syncPaneAutofitStates();
        redraw();
      });
    };
    autofitPaneRef.current = autofitPane;
    const syncSubpaneHosts = (): boolean => {
      const livePanes = api.panes();
      const p0H = Math.round(livePanes[0]?.getHeight() ?? container.current?.clientHeight ?? 0);
      const paneRoot = container.current?.closest<HTMLElement>('.chart-pane');
      if (paneRoot && p0H > 0 && paneRoot.style.getPropertyValue('--pane0-height') !== `${p0H}px`) {
        paneRoot.style.setProperty('--pane0-height', `${p0H}px`);
      }
      let allReady = true;
      for (let p = 0; p < livePanes.length; p++) {
        const paneCell = resolvePlotCell(livePanes[p].getHTMLElement());
        if (!paneCell) { allReady = false; continue; }
        if (!paneCell.style.position) paneCell.style.position = 'relative';
        let btn = paneAutofitBtns[p];
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'lg-pane-autofit-btn';
          btn.dataset.testid = 'pane-autofit-btn';
          btn.dataset.paneIndex = String(p);
          btn.dataset.autofit = 'true';
          btn.dataset.manualScale = 'false';
          btn.setAttribute('aria-pressed', 'true');
          const label = p === 0 ? 'Autofit main price pane' : `Autofit subpane ${p}`;
          btn.title = `${label} (automatically resize visible bars/indicators to fill pane)`;
          btn.setAttribute('aria-label', label);
          btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg><span>Autofit</span>';
          const targetIdx = p;
          const swallow = (e: Event) => { e.stopPropagation(); };
          btn.addEventListener('pointerdown', swallow);
          btn.addEventListener('mousedown', swallow);
          btn.addEventListener('dblclick', swallow);
          btn.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            autofitPane(targetIdx);
          });
          paneAutofitBtns[p] = btn;
        }
        if (btn.parentElement !== paneCell) paneCell.appendChild(btn);
      }
      for (const idxStr of Object.keys(paneAutofitBtns)) {
        const idx = Number(idxStr);
        if (idx >= livePanes.length) {
          paneAutofitBtns[idx]?.remove();
          delete paneAutofitBtns[idx];
        }
      }
      for (let i = 0; i < paneKeys.length; i++) {
        if (i + 1 >= livePanes.length) { allReady = false; continue; }
        const key = paneKeys[i];
        const paneCell = resolvePlotCell(livePanes[i + 1].getHTMLElement());
        if (!paneCell) { allReady = false; continue; }
        if (!paneCell.style.position) paneCell.style.position = 'relative';
        let host = subpaneHosts[key];
        if (!host) {
          host = document.createElement('div');
          host.className = 'lg-pane-strip-host';
          host.dataset.paneOwner = key;
          subpaneHosts[key] = host;
        }
        if (host.parentElement !== paneCell) paneCell.appendChild(host);
      }
      syncPaneAutofitStates();
      const nextKeys = Object.keys(subpaneHosts);
      const prevKeys = Object.keys(emittedHosts);
      if (nextKeys.length !== prevKeys.length || nextKeys.some(k => emittedHosts[k] !== subpaneHosts[k] || !subpaneHosts[k].isConnected)) {
        emittedHosts = { ...subpaneHosts };
        latest.current.onSubpaneHostsChange?.(emittedHosts);
      }
      return allReady;
    };
    let subpaneRaf = 0;
    const burstSyncSubpaneHosts = (framesLeft: number) => {
      const ready = syncSubpaneHosts();
      if (framesLeft <= 0 || (ready && framesLeft < 6)) return;
      subpaneRaf = requestAnimationFrame(() => {
        subpaneRaf = 0;
        burstSyncSubpaneHosts(framesLeft - 1);
      });
    };
    burstSyncSubpaneHosts(8);
    const isOverlayControlEvent = (event: Event) =>
      event.target instanceof Element && Boolean(event.target.closest('.lg-pane-strip-host, .lg-pane-autofit-btn, .color-picker'));
    const onClick = (event: { point?: { x: number; y: number }; paneIndex?: number }) => {
      const p = latest.current;
      if (p.replaySelecting) {
        if (!event.point || event.paneIndex !== undefined && event.paneIndex !== 0) return;
        const logical = coordinateLogical(api.timeScale(), event.point.x);
        const candle = logical === null ? null : p.candles[Math.round(logical)];
        if (candle) p.onReplaySelect?.(candle.sourceEndTime ?? candle.sourceTime ?? candle.time);
        return;
      }
      if (p.tool === 'cursor') { temporary.current = null; setTemporaryShape(null); p.onSelect(null); return; }
      if (!event.point || (event.paneIndex !== undefined && event.paneIndex !== 0)) return;
      const point = anchor(event.point.x, event.point.y);
      if (!point) return;
      if (p.tool === 'brush' || p.tool === 'highlighter' || p.tool === 'zoom-select') return;
      if (p.tool !== 'ruler' && DRAWING_SPECS[p.tool].placement === 'path') {
        if (pending.current.length >= MAX_PATH_POINTS) { p.onError?.(`Maximum ${MAX_PATH_POINTS} vertices; press Enter to finish`); return; }
        const last = pending.current.at(-1);
        if (!last || last.time !== point.time || Math.abs(last.price - point.price) > .000001) pending.current = [...pending.current, point];
        previewDrawing({ id: 'ghost', symbol: p.symbol, type: p.tool, color: p.drawingDefaults?.color ?? '#2962ff', points: pending.current, style: p.drawingDefaults }); return;
      }
      const required = p.tool === 'ruler' ? 2 : DRAWING_SPECS[p.tool].points;
      const points = [...pending.current, point];
      if (points.length < required) { pending.current = points; previewAt(point); return; }
      try {
        if (p.tool === 'ruler') { const drawing = newDrawing('measure', points, p.symbol, p.drawingDefaults); temporary.current = { ...drawing, id: '__ruler' }; setTemporaryShape(project(temporary.current)); pending.current = []; preview.current = null; setGhost(null); p.onComplete(); }
        else commitDrawing(p.tool, points);
      } catch (error) { p.onError?.(error instanceof Error ? error.message : 'Cannot place drawing'); }
    };
    const onMove = (event: { time?: unknown; point?: { x: number; y: number } }) => {
      if (syncing.current) return;
      const p = latest.current;
      incomingTime.current = undefined;
      const utcTime = typeof event.time === 'number' ? marketTimestamp(event.time, p.timezone) : null;
      const candle = p.lockedCursorTime != null ? candleAtTime(p.candles, p.lockedCursorTime) : utcTime === null ? null : lookup.current.get(utcTime) ?? null;
      if (p.lockedCursorTime != null && candle && main.current) {
        syncing.current = true;
        try { api.setCrosshairPosition(event.point ? main.current.coordinateToPrice(event.point.y) ?? candle.close : candle.close, toChartTime(candle.time), main.current); }
        finally { syncing.current = false; }
      }
      reportCrosshair(candle, 'pointer');
      if (event.point && dataWindowStateRef.current.active) p.onDataWindowMove?.(event.point);
      p.onCrosshairTime?.(candle?.sourceEndTime ?? candle?.sourceTime ?? candle?.time ?? null);
    };
    api.subscribeCrosshairMove(onMove);
    const markHistoryInteraction = (event: Event) => { if (isOverlayControlEvent(event)) return; if (event instanceof PointerEvent && (event.type === 'pointermove' ? !(event.buttons & 1) : event.button !== 0)) return; if (latest.current.tool === 'cursor') historyInteractionUntil.current = Date.now() + 3000; };
    api.timeScale().subscribeVisibleLogicalRangeChange(range => { redraw(); requestHistory(range); });
    const observer = new ResizeObserver(() => { syncSubpaneHosts(); redraw(); });
    observer.observe(container.current);
    const element = container.current;
    let pointerStart: { x: number; y: number } | null = null;
    const placementPoint = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      return anchor(Math.max(0, Math.min(api.timeScale().width() - 1, event.clientX - bounds.left)), Math.max(0, Math.min(api.panes()[0].getHeight() - 1, event.clientY - bounds.top)));
    };
    const previewPlacement = (intent: NonNullable<typeof placement.current>, end: Anchor) => {
      const type = intent.tool === 'ruler' ? 'measure' : intent.tool, count = DRAWING_SPECS[type].points;
      const points = intent.points.length ? [...intent.points, end] : count === 1 ? [end] : [intent.origin, end];
      const ghost = [...points]; while (ghost.length < count) ghost.push(end);
      previewDrawing({ id: 'ghost', symbol: latest.current.symbol, type, color: latest.current.drawingDefaults?.color ?? '#2962ff', points: ghost, style: latest.current.drawingDefaults });
      return points;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (isOverlayControlEvent(event)) return;
      if (event.button === 0 && event.isPrimary) {
        pointerStart = { x: event.clientX, y: event.clientY };
        if (latest.current.tool === 'cursor' && !latest.current.replaySelecting && latest.current.valuesOnLongPress !== false && !dataWindowStateRef.current.active && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
          if (pressTimer.current) clearTimeout(pressTimer.current);
          const bounds = element.getBoundingClientRect(), x = event.clientX - bounds.left, y = event.clientY - bounds.top;
          pressTimer.current = setTimeout(() => {
            pressTimer.current = null;
            const logical = coordinateLogical(api.timeScale(), x);
            const data = latest.current.candles;
            const candle = logical === null || !data.length ? null : data[Math.max(0, Math.min(data.length - 1, Math.round(logical)))] ?? null;
            if (candle) reportCrosshair(candle, 'pointer');
            latest.current.onDataWindowChange?.({ active: true, sticky: false, point: { x, y } });
          }, 500);
        }
        if (latest.current.tool === 'brush' || latest.current.tool === 'highlighter') {
          const bounds = element.getBoundingClientRect(), point = anchor(event.clientX - bounds.left, event.clientY - bounds.top);
          if (point) { brush.current = { id: 'brush-preview', type: latest.current.tool, color: latest.current.drawingDefaults?.color ?? '#2962ff', style: latest.current.drawingDefaults, symbol: latest.current.symbol, points: [point] }; brushPixels.current = [{ x: event.clientX - bounds.left, y: event.clientY - bounds.top }]; element.setPointerCapture(event.pointerId); capture.current = event.pointerId; redraw(); }
        } else if (latest.current.tool === 'zoom-select') {
          const bounds = element.getBoundingClientRect(); zoomStart.current = anchor(event.clientX - bounds.left, event.clientY - bounds.top);
          if (zoomStart.current) { element.setPointerCapture(event.pointerId); capture.current = event.pointerId; }
        } else if (latest.current.tool === 'ruler' || latest.current.tool !== 'cursor' && DRAWING_SPECS[latest.current.tool].placement === 'clicks') {
          const bounds = element.getBoundingClientRect(), point = anchor(event.clientX - bounds.left, event.clientY - bounds.top);
          if (point) { placement.current = { tool: latest.current.tool as DrawingType | 'ruler', origin: point, points: [...pending.current], x: event.clientX, y: event.clientY, moved: false }; element.setPointerCapture(event.pointerId); capture.current = event.pointerId; }
        }
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (dataWindowStateRef.current.active) {
        const bounds = element.getBoundingClientRect();
        latest.current.onDataWindowMove?.({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
      }
      if (latest.current.replaySelecting) {
        const bounds = element.getBoundingClientRect(), x = event.clientX - bounds.left, y = event.clientY - bounds.top;
        const logical = coordinateLogical(api.timeScale(), x);
        const index = logical === null ? -1 : Math.round(logical), candle = latest.current.candles[index];
        const center = candle ? logicalCoordinate(api.timeScale(), index) : null;
        setReplayCursor(candle && center !== null && x >= 0 && x <= api.timeScale().width() && y >= 0 && y <= api.panes()[0].getHeight() ? { x: center, time: candle.sourceEndTime ?? candle.sourceTime ?? candle.time } : null);
        return;
      }
      if (pointerStart && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 4) { if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; } }
      if (latest.current.tool === 'cursor' && ['dot', 'demonstration', 'magic'].includes(latest.current.cursorMode ?? 'cross')) {
        const bounds = element.getBoundingClientRect(), p = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
        setPointer(old => ({ ...p, trail: [...(old?.trail ?? []).slice(-14), p] }));
      } else setPointer(null);
      if (latest.current.tool !== 'cursor') { const bounds = element.getBoundingClientRect(); const x = event.clientX - bounds.left, y = event.clientY - bounds.top; drawingPointer.current = x >= 0 && x <= api.timeScale().width() && y >= 0 && y <= api.panes()[0].getHeight() ? { x, y } : null; }
      if (placement.current) {
        const intent = placement.current;
        intent.moved ||= Math.hypot(event.clientX - intent.x, event.clientY - intent.y) > 4;
        if (intent.moved) { const point = placementPoint(event); if (point) previewPlacement(intent, point); }
        return;
      }
      if (zoomStart.current) {
        const bounds = element.getBoundingClientRect(), point = anchor(event.clientX - bounds.left, event.clientY - bounds.top);
        if (point) previewDrawing({ id: 'zoom-preview', type: 'rectangle', symbol: latest.current.symbol, color: '#2962ff', points: [zoomStart.current, point] });
        return;
      }
      if (!brush.current) {
        if (latest.current.tool !== 'cursor' && drawingPointer.current) { const point = anchor(drawingPointer.current.x, drawingPointer.current.y); if (point) previewAt(point); else redraw(); }
        else if (pointerStart && latest.current.tool === 'cursor') redraw();
        return;
      }
      const bounds = element.getBoundingClientRect(), samples = event.getCoalescedEvents?.() ?? [];
      for (const sample of samples.length ? samples : [event]) {
        const pixel = { x: sample.clientX - bounds.left, y: sample.clientY - bounds.top }, point = anchor(pixel.x, pixel.y), last = brushPixels.current.at(-1);
        if (point && (!last || Math.hypot(pixel.x - last.x, pixel.y - last.y) >= .25)) { brush.current.points.push(point); brushPixels.current.push(pixel); }
      }
      if (brush.current.points.length > 4096) { brush.current.points = brush.current.points.filter((_, i, points) => i === 0 || i === points.length - 1 || i % 2 === 0); brushPixels.current = brushPixels.current.filter((_, i, points) => i === 0 || i === points.length - 1 || i % 2 === 0); }
      redraw();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
      if (isOverlayControlEvent(event)) { pointerStart = null; return; }
      const start = pointerStart; pointerStart = null;
      if (placement.current) {
        const intent = placement.current; placement.current = null;
        if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId); capture.current = null;
        if (intent.moved) {
          const type = intent.tool === 'ruler' ? 'measure' : intent.tool, point = placementPoint(event);
          if (point) {
            const points = previewPlacement(intent, point);
            try {
              if (points.length >= DRAWING_SPECS[type].points) {
                if (intent.tool === 'ruler') { temporary.current = { ...newDrawing('measure', points, latest.current.symbol, latest.current.drawingDefaults), id: '__ruler' }; pending.current = []; preview.current = null; setGhost(null); redraw(); latest.current.onComplete(); }
                else commitDrawing(type, points);
              } else pending.current = points;
            } catch (error) { latest.current.onError?.(error instanceof Error ? error.message : 'Cannot place drawing'); }
          }
          return;
        }
      }
      if (zoomStart.current) {
        const bounds = element.getBoundingClientRect(), end = anchor(event.clientX - bounds.left, event.clientY - bounds.top), from = zoomStart.current;
        zoomStart.current = null; preview.current = null; setGhost(null);
        if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId); capture.current = null;
        if (start && end && Math.abs(event.clientX - start.x) > 8) {
          const a = coordinateLogical(api.timeScale(), start.x - bounds.left), b = coordinateLogical(api.timeScale(), event.clientX - bounds.left);
          if (a !== null && b !== null) api.timeScale().setVisibleLogicalRange({ from: Math.min(a, b), to: Math.max(a, b) });
          if (Math.abs(end.price - from.price) > 0 && Math.abs(event.clientY - start.y) > 8) api.priceScale('right').setVisibleRange({ from: Math.min(from.price, end.price), to: Math.max(from.price, end.price) });
        }
        latest.current.onComplete(); redraw(); return;
      }
      if (brush.current) {
        const drawing = brush.current, points = simplifyStroke(drawing.points, brushPixels.current); brush.current = null; brushPixels.current = []; preview.current = null; setGhost(null);
        if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId); capture.current = null;
        const p = latest.current;
        try { if (points.length >= 2) commitDrawing(drawing.type, points); }
        catch (error) { p.onError?.(error instanceof Error ? error.message : 'Cannot save stroke'); }
        return;
      }
      if (!start || !event.isPrimary || event.button !== 0 || Math.abs(start.x - event.clientX) + Math.abs(start.y - event.clientY) > 5) return;
      const bounds = element.getBoundingClientRect();
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
      if (x < 0 || x >= api.timeScale().width() || y < 0 || y > api.panes()[0].getHeight()) return;
      // Own pointer events avoid the engine's 500ms double-click suppression
      // and work for both mouse clicks and real touch taps.
      onClick({ point: { x, y }, paneIndex: 0 });
    };
    const onMouseDownCapture = (event: MouseEvent) => {
      if (event.button !== 1 || isOverlayControlEvent(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
      const bounds = element.getBoundingClientRect();
      const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      const nextActive = !dataWindowStateRef.current.active;
      if (nextActive) {
        const logical = coordinateLogical(api.timeScale(), point.x);
        const data = latest.current.candles;
        const candle = logical === null || !data.length ? null : data[Math.max(0, Math.min(data.length - 1, Math.round(logical)))] ?? null;
        if (candle) reportCrosshair(candle, 'pointer');
      }
      latest.current.onDataWindowChange?.({ active: nextActive, sticky: nextActive, point });
    };
    const onAuxClick = (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault();
    };
    const onWindowPointerUp = (event: PointerEvent) => {
      syncPaneAutofitStates();
      if (snapshotLivePaneHeights(true)) redraw();
      if (event.button === 0) {
        if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
        if (dataWindowStateRef.current.active && !dataWindowStateRef.current.sticky) {
          latest.current.onDataWindowChange?.({ active: false, sticky: false });
        }
      }
    };
    element.addEventListener('pointerdown', markHistoryInteraction, { passive: true, capture: true });
    element.addEventListener('pointermove', markHistoryInteraction, { passive: true, capture: true });
    element.addEventListener('wheel', markHistoryInteraction, { passive: true, capture: true });
    element.addEventListener('mousedown', onMouseDownCapture, { capture: true });
    element.addEventListener('auxclick', onAuxClick);
    element.addEventListener('pointerdown', onPointerDown, { passive: true });
    element.addEventListener('pointerup', onPointerUp, { passive: true });
    element.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onWindowPointerUp, { passive: true });
    const cancelPointer = () => { pointerStart = null; cancelDrawing(); };
    element.addEventListener('pointercancel', cancelPointer);
    const onDoubleClick = () => finishDrawing();
    const onPointerLeave = () => { setReplayCursor(null); setPointer(null); if (pressTimer.current && !dataWindowStateRef.current.active) { clearTimeout(pressTimer.current); pressTimer.current = null; } if (latest.current.tool !== 'cursor' && capture.current === null) { drawingPointer.current = null; previewDrawing(null); } };
    element.addEventListener('dblclick', onDoubleClick);
    element.addEventListener('pointerleave', onPointerLeave);
    element.addEventListener('wheel', redraw, { passive: true });
    applyData();
    applyStrategyMarkers();
    if (preservedView.current?.context === viewContext && preservedView.current.range) api.timeScale().setVisibleLogicalRange(preservedView.current.range);
    return () => {
      syncAutofitRef.current = null;
      autofitPaneRef.current = null;
      if (subpaneRaf) cancelAnimationFrame(subpaneRaf);
      for (const host of Object.values(subpaneHosts)) host.remove();
      for (const btn of Object.values(paneAutofitBtns)) btn.remove();
      snapshotLivePaneHeights(false);
      observer.disconnect();
      if (pressTimer.current) clearTimeout(pressTimer.current);
      element.removeEventListener('pointerdown', markHistoryInteraction, true);
      element.removeEventListener('pointermove', markHistoryInteraction, true);
      element.removeEventListener('wheel', markHistoryInteraction, true);
      element.removeEventListener('mousedown', onMouseDownCapture, true);
      element.removeEventListener('auxclick', onAuxClick);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      element.removeEventListener('pointercancel', cancelPointer);
      element.removeEventListener('dblclick', onDoubleClick);
      element.removeEventListener('pointerleave', onPointerLeave);
      element.removeEventListener('wheel', redraw);
      if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; }
      if (capture.current !== null && element.hasPointerCapture(capture.current)) element.releasePointerCapture(capture.current);
      capture.current = null;
      preservedView.current = { context: viewContext, range: api.timeScale().getVisibleLogicalRange() };
      tradeMarkers.current?.detach(); tradeMarkers.current = null;
      api.remove(); chart.current = null; main.current = null; countdown.current = null; lastPriceLabel.current = null; entries.current = []; customScriptAnchors.current.clear();
      pending.current = []; placement.current = null; draft.current = null; dragging.current = null; brush.current = null; brushPixels.current = []; preview.current = null; zoomStart.current = null;
    };
    // Engine lifetime is controlled by chart configuration, not by changing data/callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.symbol, props.interval, props.chartType, indicatorKey, customScriptKey, props.showVolume, props.showGrid, props.volumeOverlay, props.timezone, props.referenceGold, props.referenceTetherGold, chartSettingsKey, props.theme]);

  // Tick tape trades arrive asynchronously; a stable key keeps the effect dep
  // list length constant across renders (trades may be undefined initially).
  const tradesKey = props.trades ? String(props.trades.length) + ':' + String(props.trades.at(-1)?.time ?? 0) : '';
  useEffect(() => { applyData(); }, [props.candles, tradesKey, indicatorInputsKey, props.customPlots, props.profileData, props.indicatorsHidden]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { applyStrategyMarkers(); }, [markers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { redraw(); }, [props.drawings, props.drawingsHidden]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { main.current?.applyOptions({}); redraw(); }, [props.vhatkarResult, props.vhatkarSideways, props.vhatkarTradeZones, props.indicatorsHidden]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { redraw(); }, [props.positionsHidden, props.chartId, props.layoutId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const series = main.current, lines: IPriceLine[] = [], account = props.paperAccount;
    if (series && account && !props.positionsHidden) {
      const holding = account.holdings[props.symbol];
      const pal = chartPalette(latest.current.theme);
      if (holding) lines.push(series.createPriceLine({ price: holding.average, color: pal.blue, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `Paper position · ${holding.quantity}` }));
      for (const order of account.orders.filter(o => o.symbol === props.symbol).slice(0, 3)) lines.push(series.createPriceLine({ price: order.price, color: order.side === 'buy' ? pal.up : pal.down, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: `Paper ${order.side.toUpperCase()} · ${order.quantity}` }));
    }
    if (container.current?.parentElement) container.current.parentElement.dataset.paperOverlays = String(lines.length);
    return () => { if (main.current === series) for (const line of lines) series?.removePriceLine(line); };
  }, [props.paperAccount, props.positionsHidden, props.symbol, props.interval, props.chartType, indicatorKey, customScriptKey, props.showVolume, props.showGrid, props.volumeOverlay, props.timezone, props.referenceGold, props.referenceTetherGold]);
  useEffect(() => {
    const pal = chartPalette(props.theme);
    const visible = props.tool === 'cursor' && !props.replaySelecting && (props.cursorMode ?? 'cross') === 'cross';
    const selecting = props.tool === 'cursor' && !props.replaySelecting && !(props.dataWindowActive && !props.dataWindowSticky);
    if (props.dataWindowActive) {
      chart.current?.applyOptions({
        crosshair: {
          mode: CrosshairMode.Magnet,
          vertLine: { visible: true, color: '#555555', width: 1, style: LineStyle.LargeDashed, labelVisible: true, labelBackgroundColor: pal.crosshairLabel },
          horzLine: { visible: false, labelVisible: false },
        },
        handleScale: props.dataWindowSticky
          ? { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true, axisDoubleClickReset: true }
          : { axisPressedMouseMove: { time: false, price: false }, mouseWheel: false, pinch: false, axisDoubleClickReset: false },
        handleScroll: { mouseWheel: Boolean(props.dataWindowSticky), pressedMouseMove: selecting, horzTouchDrag: selecting, vertTouchDrag: selecting },
      });
    } else {
      chart.current?.applyOptions({
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { visible, color: pal.crosshair, width: 1, style: LineStyle.Dashed, labelVisible: visible, labelBackgroundColor: pal.crosshairLabel },
          horzLine: { visible, color: pal.crosshair, width: 1, style: LineStyle.Dashed, labelVisible: visible, labelBackgroundColor: pal.crosshairLabel },
        },
        handleScale: { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true, axisDoubleClickReset: true },
        handleScroll: { mouseWheel: true, pressedMouseMove: selecting, horzTouchDrag: selecting, vertTouchDrag: selecting },
      });
    }
    setPointer(null);
    for (const { series, kind } of entries.current) if (kind !== 'main') series.applyOptions({ visible: !props.indicatorsHidden });
    for (const anchor of customScriptAnchors.current.values()) { anchor.series.applyOptions({ visible: !props.indicatorsHidden }); anchor.overlaySeries.applyOptions({ visible: !props.indicatorsHidden }); }
  }, [props.dataWindowActive, props.dataWindowSticky, props.theme, props.cursorMode, props.tool, props.replaySelecting, props.indicatorsHidden, props.symbol, props.interval, indicatorKey, customScriptKey, props.chartType, props.showVolume, props.showGrid, props.volumeOverlay, props.timezone, props.referenceGold, props.referenceTetherGold]);
  useEffect(() => { redraw(); }, [props.reservedTopSpace]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    pending.current = []; placement.current = null; brush.current = null; brushPixels.current = []; preview.current = null; drawingPointer.current = null; zoomStart.current = null; setGhost(null);
    if (props.tool !== 'cursor') { temporary.current = null; setTemporaryShape(null); }
    setReplayCursor(null);
    const selecting = props.tool === 'cursor' && !props.replaySelecting && !(props.dataWindowActive && !props.dataWindowSticky);
    chart.current?.applyOptions({ handleScroll: { pressedMouseMove: selecting, horzTouchDrag: selecting, vertTouchDrag: selecting } });
  }, [props.dataWindowActive, props.dataWindowSticky, props.tool, props.replaySelecting, props.symbol, props.interval, props.chartType, indicatorKey, customScriptKey, props.showVolume, props.showGrid, props.volumeOverlay, props.timezone, props.referenceGold, props.referenceTetherGold]);
  async function captureImage(maxWidth=Infinity) {
    const canvas = chart.current?.takeScreenshot(); if(!canvas)return null;
    for (const overlay of [customScriptSvg.current, indicatorSvg.current, svg.current]) if (overlay) {
      const clone=overlay.cloneNode(true) as SVGSVGElement;
      clone.querySelectorAll('[data-handle]').forEach(el=>el.remove());clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
      const source=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'}));
      try{const image=new Image();image.src=source;await image.decode();canvas.getContext('2d')?.drawImage(image,0,0,canvas.width,canvas.height);}finally{URL.revokeObjectURL(source);}
    }
    if(canvas.width>maxWidth){const scaled=document.createElement('canvas');scaled.width=maxWidth;scaled.height=Math.round(canvas.height*maxWidth/canvas.width);scaled.getContext('2d')?.drawImage(canvas,0,0,scaled.width,scaled.height);return scaled.toDataURL('image/png');}
    return canvas.toDataURL('image/png');
  }
  useImperativeHandle(ref, () => ({
    captureImage,
    cancelDrawing,
    finishDrawing,
    focusDrawing: drawing => {
      const api = chart.current, data = latest.current.candles;
      if (!api || !data.length) return;
      const start = Math.min(...drawing.points.map(point => point.time)), end = Math.max(...drawing.points.map(point => point.time));
      const step = intervalMinutes(latest.current.interval) * 60;
      const indexAt = (time: number) => {
        const index = data.findIndex(candle => candle.time >= time);
        return index < 0 ? data.length - 1 + (time - data.at(-1)!.time) / step : index === 0 ? (time - data[0].time) / step : index;
      };
      const from = indexAt(start) - 15, to = Math.max(from + 90, indexAt(end) + 15);
      api.timeScale().setVisibleLogicalRange({ from, to });
      const bars = data.slice(Math.max(0, Math.floor(from)), Math.ceil(to) + 1);
      const values = [...drawing.points.map(point => point.price), ...bars.flatMap(candle => [candle.low, candle.high])];
      const low = Math.min(...values), high = Math.max(...values), padding = Math.max((high - low) * .12, high * .001);
      api.priceScale('right').setVisibleRange({ from: Math.max(Number.EPSILON, low - padding), to: high + padding });
      redraw();
    },
    zoom: factor => { const api = chart.current, range = api?.timeScale().getVisibleLogicalRange(); if (!api || !range) return; const center = (range.from + range.to) / 2, half = (range.to - range.from) / 2 / factor; api.timeScale().setVisibleLogicalRange({ from: center - half, to: center + half }); redraw(); },
    syncCrosshair,
    autoScale: enabled => {
      const api = chart.current;
      if (!api) return;
      if (enabled && autofitPaneRef.current) {
        for (let p = 0; p < api.panes().length; p++) autofitPaneRef.current(p);
      } else {
        api.priceScale('right').setAutoScale(enabled);
        syncAutofitRef.current?.();
        redraw();
      }
    },
    goToDate: time => {
      const api = chart.current, data = latest.current.candles;
      if (!api || !data.length || !Number.isFinite(time) || time < data[0].time || time > data.at(-1)!.time) return false;
      let low = 0, high = data.length - 1;
      while (low < high) { const middle = (low + high) >>> 1; if (data[middle].time < time) low = middle + 1; else high = middle; }
      const range = api.timeScale().getVisibleLogicalRange(), half = Math.max(10, ((range?.to ?? 90) - (range?.from ?? 0)) / 2);
      api.timeScale().setVisibleLogicalRange({ from: low - half, to: low + half });
      api.priceScale('right').setAutoScale(true);
      redraw();
      return true;
    },
    fit: () => {
      historyInteractionUntil.current = 0;
      historyDemand.current = false;
      const api = chart.current, data = latest.current.candles;
      if (data.length) api?.timeScale().setVisibleLogicalRange({ from: -.5, to: data.length + 5 });
      if (api && autofitPaneRef.current) {
        for (let p = 0; p < api.panes().length; p++) autofitPaneRef.current(p);
      } else if (api) {
        for (const paneObj of api.panes()) {
          for (const s of paneObj.getSeries()) s.priceScale().setAutoScale(true);
        }
      }
      redraw();
    },
    range: days => {
      const data = latest.current.candles;
      if (!data.length) return;
      if (days === null) chart.current?.timeScale().setVisibleLogicalRange({ from: -.5, to: data.length + 5 });
      else chart.current?.timeScale().setVisibleRange({ from: toChartTime(Math.max(data[0].time, data.at(-1)!.time - days * 86400)), to: toChartTime(data.at(-1)!.time) });
      redraw();
    },
    screenshot: async () => {
      const image=await captureImage();if(!image)return;
      const link = document.createElement('a');
      link.download = `firstchartview-${latest.current.symbol}-${latest.current.interval}.png`;
      link.href = image; link.click();
    },
  }));

  useEffect(() => { redraw(); if (props.lockedCursorTime == null) chart.current?.clearCrosshairPosition(); }, [props.lockedCursorTime]);

  function renderShape(item: Projected, isGhost = false) {
    const { drawing: d, points } = item;
    const a = points[0], b = points[1] ?? a;
    const c = points[2] ?? b, selected = props.selected === d.id;
    if (isGhost && DRAWING_SPECS[d.type].points > 1 && points.every(p => p.x === a.x && p.y === a.y)) return <g key={d.id} />;
    const locked = !!props.drawingsLocked || !!d.locked;
    const eraser = props.cursorMode === 'eraser';
    const selectable = !isGhost && d.id !== '__ruler' && props.tool === 'cursor' && !props.replaySelecting;
    const editable = selectable && !locked;
    function dragStart(e: React.PointerEvent<SVGElement>, index: number | null) {
      if (!selectable || e.button !== 0 || !svg.current) return;
      e.preventDefault(); e.stopPropagation();
      if (locked) { if (!eraser) latest.current.onSelect(d.id); return; }
      if (eraser) { e.preventDefault(); e.stopPropagation(); latest.current.onDrawings(latest.current.drawings.filter(value => value.id !== d.id)); latest.current.onSelect(null); return; }
      e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
      const rect = svg.current.getBoundingClientRect();
      dragging.current = { drawing: d, index, start: anchor(e.clientX - rect.left, e.clientY - rect.top) };
      draft.current = { ...d, points: d.points.map(p => ({ ...p })) }; latest.current.onSelect(d.id);
    }
    function dragMove(e: React.PointerEvent<SVGElement>) {
      const drag = dragging.current;
      if (!drag || !svg.current || latest.current.drawingsLocked || latest.current.drawings.find(d => d.id === drag.drawing.id)?.locked) return;
      const rect = svg.current.getBoundingClientRect(), point = anchor(e.clientX - rect.left, e.clientY - rect.top);
      if (!point) return;
      if (drag.index !== null) draft.current = moveDrawingAnchor(drag.drawing, drag.index, point);
      else if (drag.start) draft.current = translateDrawing(drag.drawing, drag.start, point);
      redraw();
    }
    function dragEnd(e: React.PointerEvent<SVGElement>) {
      if (!dragging.current) return;
      try { if (draft.current && !latest.current.drawingsLocked && !latest.current.drawings.find(value => value.id === dragging.current!.drawing.id)?.locked && JSON.stringify(draft.current.points) !== JSON.stringify(dragging.current.drawing.points)) latest.current.onDrawings(parseDrawings(latest.current.drawings.map(value => value.id === dragging.current!.drawing.id ? draft.current! : value))); }
      catch (error) { latest.current.onError?.(error instanceof Error ? error.message : 'Cannot move drawing'); }
      draft.current = null; dragging.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); redraw();
    }
    const dash = d.style?.lineStyle === 'dashed' ? '7 5' : d.style?.lineStyle === 'dotted' ? '2 4' : undefined;
    const common = { stroke: d.color, strokeWidth: d.style?.lineWidth ?? (selected ? 2 : 1.5), strokeDasharray: isGhost && d.type !== 'brush' && d.type !== 'highlighter' ? '5 4' : dash, style: { pointerEvents: selectable ? 'all' as const : 'none' as const, cursor: eraser ? 'crosshair' : locked ? 'default' : 'move' }, onClick: (e: React.MouseEvent) => { e.stopPropagation(); if (selectable && !eraser) props.onSelect(d.id); }, onDoubleClick: (e: React.MouseEvent) => { e.stopPropagation(); if (selectable && !eraser) props.onEditDrawing?.(d.id); }, onContextMenu: (e: React.MouseEvent) => { if (!selectable || eraser) return; e.preventDefault(); e.stopPropagation(); props.onSelect(d.id); props.onEditDrawing?.(d.id); }, onPointerDown: (e: React.PointerEvent<SVGElement>) => dragStart(e, null), onPointerMove: dragMove, onPointerUp: dragEnd, onPointerCancel: () => { draft.current = null; dragging.current = null; redraw(); } };
    const fill = d.color, opacity = d.style?.fillOpacity ?? .07;
    let hit: ReturnType<typeof primitiveHitPath> = null;
    const lineHit = (x1: number, y1: number, x2: number, y2: number) => ({ d: `M${x1},${y1}L${x2},${y2}`, filled: false });
    if (d.type === 'trend' || d.type === 'arrow') hit = lineHit(a.x, a.y, b.x, b.y);
    else if (d.type === 'horizontal') hit = lineHit(0, a.y, size.width, a.y);
    else if (d.type === 'vertical') hit = lineHit(a.x, 0, a.x, size.mainHeight);
    else if (d.type === 'ray') { const dx = b.x - a.x, dy = b.y - a.y, x = dx === 0 ? a.x : dx > 0 ? size.width : 0, y = dx === 0 ? dy > 0 ? size.mainHeight : 0 : a.y + dy / dx * (x - a.x); hit = lineHit(a.x, a.y, x, y); }
    else if (d.type === 'brush' || d.type === 'highlighter') hit = { d: `M${points.map(p => `${p.x},${p.y}`).join('L')}`, filled: false };
    else if (d.type === 'rectangle') hit = primitiveHitPath({ kind: 'rect', attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) } });
    else if (d.type === 'ellipse') hit = primitiveHitPath({ kind: 'ellipse', attrs: { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, rx: Math.max(1, Math.abs(b.x - a.x) / 2), ry: Math.max(1, Math.abs(b.y - a.y) / 2), fill: d.color } });
    else if (d.type === 'text') hit = primitiveHitPath({ kind: 'text', attrs: { x: a.x, y: a.y, fontSize: d.style?.fontSize ?? 16 }, text: d.text });
    return <g key={d.id} data-drawing-id={d.id} data-drawing-type={d.type}>
      {selectable && hit && <path data-hit-target d={hit.d} {...common} fill={hit.filled ? 'transparent' : 'none'} stroke="transparent" strokeWidth={Math.max(12, (d.style?.lineWidth ?? 2) + 8)} style={{ pointerEvents: hit.filled ? 'all' : 'stroke', cursor: eraser ? 'crosshair' : locked ? 'default' : 'move' }} />}
      {!LEGACY_DRAWINGS.has(d.type) && <g {...common}><AdvancedDrawing drawing={d} points={points} interactive={selectable} environment={{ width: size.width, height: size.mainHeight, candles: props.candles, interval: intervalMinutes(props.interval), calculations, project: anchor => project({ ...d, points: [anchor] })?.points[0] ?? null }} /></g>}
      {d.type === 'trend' && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...common} />}
      {d.type === 'ray' && (() => {
        const dx = b.x - a.x, dy = b.y - a.y, x = dx === 0 ? a.x : dx > 0 ? size.width : 0, y = dx === 0 ? dy > 0 ? size.mainHeight : 0 : a.y + dy / dx * (x - a.x);
        return <line x1={a.x} y1={a.y} x2={x} y2={y} {...common} />;
      })()}
      {d.type === 'horizontal' && <><line x1={0} y1={a.y} x2={size.width} y2={a.y} {...common} /><text x={size.width - 8} y={a.y - 7} textAnchor="end" fill={d.color} fontSize="11">{formatInstrumentPrice(d.symbol, d.points[0].price)}</text></>}
      {d.type === 'vertical' && <line x1={a.x} y1={0} x2={a.x} y2={size.mainHeight} {...common} />}
      {d.type === 'rectangle' && <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.max(1, Math.abs(a.x - b.x))} height={Math.max(1, Math.abs(a.y - b.y))} fill={fill} fillOpacity={opacity} {...common} />}
      {d.type === 'ellipse' && <ellipse cx={(a.x + b.x) / 2} cy={(a.y + b.y) / 2} rx={Math.max(1, Math.abs(a.x - b.x) / 2)} ry={Math.max(1, Math.abs(a.y - b.y) / 2)} fill={fill} fillOpacity={opacity} {...common} />}
      {d.type === 'triangle' && <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y}`} fill={fill} fillOpacity={opacity} {...common} />}
      {d.type === 'channel' && (() => { const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy || 1, t = ((c.x - a.x) * dx + (c.y - a.y) * dy) / length, ox = c.x - a.x - t * dx, oy = c.y - a.y - t * dy; const frame = d.geometryVersion === 2 ? cursorRectangle(a, b, c) : [a, b, { x: b.x + ox, y: b.y + oy }, { x: a.x + ox, y: a.y + oy }]; return <><polygon points={frame.map(p => `${p.x},${p.y}`).join(' ')} fill={fill} fillOpacity={opacity} {...common} /><line x1={(frame[0].x + frame[3].x) / 2} y1={(frame[0].y + frame[3].y) / 2} x2={(frame[1].x + frame[2].x) / 2} y2={(frame[1].y + frame[2].y) / 2} {...common} strokeDasharray="5 4" /></>; })()}
      {d.type === 'arrow' && (() => {
        const angle = Math.atan2(b.y - a.y, b.x - a.x), head = 10;
        return <><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...common} /><polyline points={`${b.x - head * Math.cos(angle - .45)},${b.y - head * Math.sin(angle - .45)} ${b.x},${b.y} ${b.x - head * Math.cos(angle + .45)},${b.y - head * Math.sin(angle + .45)}`} fill="none" {...common} /></>;
      })()}
      {d.type === 'text' && <text x={a.x} y={a.y} fontSize={d.style?.fontSize ?? 16} fontFamily="system-ui, sans-serif" fill={d.color} {...common} stroke="none">{d.text}</text>}
      {d.type === 'note' && (() => { const fontSize = d.style?.fontSize ?? 14, wrap = Math.max(8, Math.floor(164 / (fontSize * .6))), lines = (d.text ?? 'Note').split('\n').flatMap(line => line.match(new RegExp(`.{1,${wrap}}`, 'g')) ?? ['']); return <g {...common}><rect x={a.x} y={a.y - 24} width={180} height={Math.max(38, lines.length * (fontSize + 4) + 14)} fill={fill} fillOpacity={Math.max(.08, opacity)} rx={4} /><text x={a.x + 8} y={a.y - 6} fill={d.color} stroke="none" fontSize={fontSize}>{lines.map((line, i) => <tspan key={i} x={a.x + 8} dy={i ? fontSize + 4 : 0}>{line}</tspan>)}</text></g>; })()}
      {d.type === 'price-label' && <g {...common}><path d={`M${a.x} ${a.y}l10 -9h96v18h-96z`} fill={d.color} stroke="none" /><text x={a.x + 17} y={a.y + 4} fill="white" stroke="none" fontSize={12}>{formatInstrumentPrice(d.symbol, d.points[0].price)}</text></g>}
      {d.type === 'icon' && <g {...common} fill="none" transform={`translate(${a.x - 12},${a.y - 12})`} data-icon={d.style?.icon ?? 'star'}>{(d.style?.icon ?? 'star') === 'star' ? <path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" /> : d.style?.icon === 'check' ? <path d="m3 12 6 6L21 4" /> : d.style?.icon === 'flag' ? <><path d="M5 22V2m0 1h14l-4 5 4 5H5" /></> : <><circle cx={12} cy={12} r={10} /><path d="M7 14q5 7 10 0m-10-6v1m10-1v1" /></>}</g>}
      {(d.type === 'brush' || d.type === 'highlighter') && <polyline points={points.map(p => `${p.x},${p.y}`).join(' ')} fill="none" strokeLinecap="round" strokeLinejoin="round" {...common} strokeWidth={d.style?.lineWidth ?? (d.type === 'highlighter' ? 12 : 2)} opacity={d.type === 'highlighter' ? d.style?.fillOpacity ?? .3 : 1} />}
      {['measure', 'price-range', 'date-range'].includes(d.type) && (() => {
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, minutes = Math.round(Math.abs(d.points[1].time - d.points[0].time) / 60), bars = Math.round(minutes / intervalMinutes(props.interval));
        const delta = d.points[1].price - d.points[0].price, volume = candlesInRange(props.candles, d.points[0].time, d.points[1].time).reduce((sum, c) => sum + c.volume, 0);
        const text = [d.type !== 'date-range' ? `${formatInstrumentPrice(d.symbol, delta)} (${((d.points[1].price / d.points[0].price - 1) * 100).toFixed(2)}%)${d.symbol === 'XAUUSD' ? ` ${(delta * 100).toFixed(1)}` : ''}` : '', d.type !== 'price-range' ? `${bars} bars, ${minutes}m` : '', `Vol ${compact(volume)}`].filter(Boolean);
        if (d.id === '__ruler') text[0] = `RULER · ${text[0]}`;
        const height = text.length * 20 + 8, width = 220, x = Math.max(2, Math.min(cx - width / 2, size.width - width - 2)), y = Math.max(2, Math.min(Math.max(a.y, b.y) + 9, size.mainHeight - height - 2));
        const stroke = { ...common, stroke: d.color };
        return <><rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.max(1, Math.abs(a.x - b.x))} height={Math.max(1, Math.abs(a.y - b.y))} fill={d.color} fillOpacity={Math.max(.12, opacity)} {...stroke} />{d.type !== 'price-range' && <><line x1={a.x} y1={cy} x2={b.x} y2={cy} {...stroke} /><path d={`M${b.x - Math.sign(b.x - a.x || 1) * 6},${cy - 5}L${b.x},${cy}L${b.x - Math.sign(b.x - a.x || 1) * 6},${cy + 5}`} fill="none" {...stroke} /></>}{d.type !== 'date-range' && <><line x1={cx} y1={a.y} x2={cx} y2={b.y} {...stroke} /><path d={`M${cx - 5},${b.y - Math.sign(b.y - a.y || 1) * 6}L${cx},${b.y}L${cx + 5},${b.y - Math.sign(b.y - a.y || 1) * 6}`} fill="none" {...stroke} /></>}<rect x={x} y={y} width={width} height={height} rx={5} {...stroke} fill={d.color} /><text x={x + width / 2} y={y + 18} textAnchor="middle" fill="white" fontSize={12} stroke="none" style={{ pointerEvents: 'none' }}>{text.map((value, i) => <tspan key={i} x={x + width / 2} dy={i ? 20 : 0}>{value}</tspan>)}</text></>;
      })()}
      {(d.type === 'long-position' || d.type === 'short-position') && (() => {
        const x = Math.min(a.x, b.x, c.x), width = Math.max(60, Math.max(a.x, b.x, c.x) - x);
        let metrics: ReturnType<typeof positionMetrics> | null = null;
        try { metrics = positionMetrics(d.type, d.points); } catch {}
        const label = metrics ? `${d.type === 'long-position' ? 'Long' : 'Short'} · R/R ${metrics.ratio.toFixed(2)} · Entry ${formatInstrumentPrice(d.symbol, metrics.entry)}` : 'Choose entry / stop / target';
        return <g {...common}>
          <rect x={x} y={Math.min(a.y, b.y)} width={width} height={Math.abs(b.y - a.y)} fill="#f23645" fillOpacity={.2} stroke="#f23645" />
          <rect x={x} y={Math.min(a.y, c.y)} width={width} height={Math.abs(c.y - a.y)} fill="#049981" fillOpacity={.2} stroke="#049981" />
          <line x1={x} y1={a.y} x2={x + width} y2={a.y} />
          <text x={x + 5} y={a.y - 7} stroke="none" fill={d.color} fontSize={11}>{label}</text>
          {metrics && <>
            <text x={x + 5} y={b.y + (b.y > a.y ? 15 : -7)} stroke="none" fill="#f23645" fontSize={11}>Stop {formatInstrumentPrice(d.symbol, metrics.stop)} · {(metrics.risk / metrics.entry * 100).toFixed(2)}%</text>
            <text x={x + 5} y={c.y + (c.y > a.y ? 15 : -7)} stroke="none" fill="#049981" fontSize={11}>Target {formatInstrumentPrice(d.symbol, metrics.target)} · {(metrics.reward / metrics.entry * 100).toFixed(2)}%</text>
          </>}
        </g>;
      })()}
      {(d.type === 'fib' || d.type === 'fib-extension') && (d.style?.fibLevels ?? (d.type === 'fib' ? [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] : [0, .618, 1, 1.618, 2.618])).map((level, i) => {
        const y = d.type === 'fib' ? a.y + (b.y - a.y) * level : c.y + (b.y - a.y) * level;
        const color = ['#ef5350', '#e5a529', '#26a69a', '#26a69a', '#2962ff', '#8b5cf6', '#687080'][i % 7];
        const endX = d.type === 'fib-extension' && d.geometryVersion === 2 ? c.x : b.x;
        return <g key={level}><line x1={a.x} y1={y} x2={endX} y2={y} {...common} stroke={color} /><text x={Math.min(a.x, endX) + 4} y={y - 4} fill={color} fontSize="10">{level} ({formatInstrumentPrice(d.symbol, (d.type === 'fib' ? d.points[0].price : d.points[2].price) + (d.points[1].price - d.points[0].price) * level)})</text></g>;
      })}
      {d.geometryVersion === 2 && (DRAWING_SPECS[d.type].data || DRAWING_SPECS[d.type].family === 'fibonacci' || ['channel', 'curve', 'double-curve', 'arc', 'rotated-rectangle', 'ghost-feed', 'cyclic-lines', 'time-cycles', 'sine-line', 'measure', 'price-range', 'date-range'].includes(d.type) || d.type.includes('pitchfork')) && <g {...common}><CursorAnchorGuide points={points} color={d.color} /></g>}
      {selected && editable && points.map((p, index) => (d.type === 'brush' || d.type === 'highlighter') && index !== 0 && index !== points.length - 1 ? null : <g key={index}><path data-handle-hit d={`M${p.x - 10},${p.y}a10,10 0 1,0 20,0a10,10 0 1,0 -20,0`} fill="transparent" style={{ pointerEvents: 'all', cursor: 'grab' }} onPointerDown={e => dragStart(e, index)} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={() => { draft.current = null; dragging.current = null; redraw(); }} /><circle data-handle cx={p.x} cy={p.y} r={5} fill="white" stroke={d.color} strokeWidth={2} style={{ pointerEvents: 'all', cursor: 'grab' }} onPointerDown={e => dragStart(e, index)} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={() => { draft.current = null; dragging.current = null; redraw(); }} /></g>)}
    </g>;
  }
  renderer.current = item => renderShape(item);

  return <div className={`chart-canvas ${props.tool !== 'cursor' ? 'drawing-active' : ''} ${props.replaySelecting ? 'replay-selecting' : ''} cursor-${props.cursorMode ?? 'cross'}`} data-testid="chart" data-strategy-marker-count={markers.length} data-strategy-markers={JSON.stringify(markers.map(marker => ({ id: marker.id, strategyId: marker.strategyId, kind: marker.kind, time: marker.fillTime, chartTime: Number(marker.time) })))} data-cursor-mode={props.cursorMode ?? 'cross'} data-replay-selecting={!!props.replaySelecting} aria-label={`${props.symbol} interactive price chart`} onContextMenu={event => { if (!props.onContextMenu) return; event.preventDefault(); const x = event.clientX, y = event.clientY; requestAnimationFrame(() => requestAnimationFrame(() => { if (!container.current) return; const point = contextPoint(x, y); latest.current.onContextMenu?.({ x, y, time: point?.time ?? null, price: point?.price ?? null }); })); }}>
    <div ref={container} className="chart-engine" data-chart-type={props.chartType} data-last-source-time={props.candles.at(-1)?.sourceEndTime ?? props.candles.at(-1)?.sourceTime ?? props.candles.at(-1)?.time} data-candle-count={props.candles.length} data-first-candle-time={props.candles[0]?.time} />
    <span ref={countdownText} className="sr-only" role="timer" aria-label="Time left in current candle" aria-live="off" />
    {props.lockedCursorTime != null && lockedCursorX !== null && <svg className="locked-cursor-overlay" data-testid="locked-chart-cursor" data-time={props.lockedCursorTime} width={size.width} height={size.mainHeight}><line x1={lockedCursorX} x2={lockedCursorX} y1={0} y2={size.mainHeight} stroke={chartPalette(props.theme).crosshair} strokeDasharray="4 4" /></svg>}
    {!props.indicatorsHidden && <CustomScriptDrawingOverlay svgRef={customScriptSvg} drawings={customScriptDrawings} width={size.outerWidth} height={size.height} />}
    {props.vhatkarResult && vhatkarProjection && !props.indicatorsHidden && <svg ref={indicatorSvg} className="indicator-overlay" width={size.outerWidth} height={size.height} viewBox={`0 0 ${size.outerWidth} ${size.height}`} aria-label="Vhatkar calculated levels"><defs><clipPath id={`${clipId}-indicator`}><rect width={size.width} height={size.mainHeight} /></clipPath></defs><g clipPath={`url(#${clipId}-indicator)`}><VhatkarOverlay result={props.vhatkarResult} projection={vhatkarProjection} sideways={!!props.vhatkarSideways} tradeZones={!!props.vhatkarTradeZones} symbol={props.symbol} dark={props.theme === 'dark'} /></g></svg>}
    <svg ref={svg} className="drawing-overlay" width={size.outerWidth} height={size.height} viewBox={`0 0 ${size.outerWidth} ${size.height}`} aria-label="Chart drawings">
      <defs><clipPath id={clipId}><rect width={size.width} height={size.mainHeight} /></clipPath></defs>
      <g clipPath={`url(#${clipId})`}>{projected.map(item => <DrawingObject key={item.drawing.id} item={item} renderer={renderer} selected={props.selected === item.drawing.id} editable={props.tool === 'cursor' && !props.drawingsLocked && !item.drawing.locked} eraser={props.cursorMode === 'eraser'} replaySelecting={!!props.replaySelecting} width={size.width} height={size.mainHeight} candles={props.candles} interval={props.interval} />)}{ghost && renderShape(ghost, true)}{temporaryShape && renderShape(temporaryShape, true)}{props.tool !== 'cursor' && pending.current.map((point, i) => { const p = project({ id: 'anchor', type: 'trend', points: [point], color: '#2962ff', symbol: props.symbol })?.points[0]; return p ? <circle key={i} data-preview-anchor cx={p.x} cy={p.y} r={4} fill="white" stroke="#2962ff" style={{ pointerEvents: 'none' }} /> : null; })}{props.tool !== 'cursor' && cursorPoint && <path data-drawing-cursor data-x={cursorPoint.x} data-y={cursorPoint.y} d={`M0,${cursorPoint.y}H${size.width}M${cursorPoint.x},0V${size.mainHeight}`} stroke="#92979d" strokeDasharray="4 4" strokeWidth={1} style={{ pointerEvents: 'none' }} />}</g>
      {pointer && props.tool === 'cursor' && <g style={{ pointerEvents: 'none' }} data-pointer-effect={props.cursorMode}>{props.cursorMode === 'dot' ? <circle cx={pointer.x} cy={pointer.y} r={3} fill="#131722" /> : props.cursorMode === 'demonstration' ? <><circle cx={pointer.x} cy={pointer.y} r={16} fill="#f23645" fillOpacity={.18} stroke="#f23645" /><circle cx={pointer.x} cy={pointer.y} r={3} fill="#f23645" /></> : pointer.trail.map((p, i) => <path key={i} d={`M${p.x - 4},${p.y}h8m-4-4v8`} stroke="#8b5cf6" opacity={(i + 1) / 15} />)}</g>}
    </svg>
    {props.replaySelecting && <>
      <span className="replay-selection-hint">Select the bar where replay should begin</span>
      {replayCursor && <svg className="replay-selection-overlay" width={size.outerWidth} height={size.height} viewBox={`0 0 ${size.outerWidth} ${size.height}`} aria-label="Replay starting bar marker" data-testid="replay-selection-marker" data-time={replayCursor.time}>
        <rect x={replayCursor.x - 8} y={0} width={16} height={size.mainHeight} fill="#2962ff" fillOpacity={.08} />
        <line x1={replayCursor.x} y1={0} x2={replayCursor.x} y2={size.height - 24} stroke="#2962ff" strokeWidth={2} />
        <path d={`M${replayCursor.x - 6},0H${replayCursor.x + 6}L${replayCursor.x},8Z`} fill="#2962ff" />
        <rect x={Math.max(0, Math.min(size.width - 190, replayCursor.x - 95))} y={size.height - 24} width={190} height={24} rx={3} fill="#2962ff" />
        <text x={Math.max(0, Math.min(size.width - 190, replayCursor.x - 95)) + 95} y={size.height - 8} fontSize={11} textAnchor="middle" fill="white">{new Date(replayCursor.time * 1000).toLocaleString('en-GB', { timeZone: props.timezone ?? 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</text>
      </svg>}
    </>}
    {props.showVolume && !props.indicatorsHidden && props.volumeOverlay !== false && volumeBadge && <span className={`volume-axis-badge ${props.candles.at(-1) && props.candles.at(-1)!.close < props.candles.at(-1)!.open ? 'negative-volume' : ''}`} style={{ top: volumeBadge.y - 9 }}>{volumeBadge.value}</span>}
    {!props.candles.length && <div className="chart-empty">{props.emptyMessage ?? <><span className="spinner" />Loading chart data…</>}</div>}
  </div>;
}));
