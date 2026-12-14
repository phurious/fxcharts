'use client';
// DataWindow — floating bar & indicator readout ported 1:1 from Charts.Web
// web/modules/dataWindow.js.
//
// Activated by:
//   1. Middle-click on the chart surface ("sticky" toggle mode — stays open and
//      tracks the mouse/crosshair while pan/zoom remain enabled; second
//      middle-click closes it).
//   2. Primary-button click-and-hold (500ms stationary within 4px tolerance —
//      disables pan/zoom while held and closes on primary mouseup).
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { bollinger, closes, ema, macd, rsi, sma } from '@/lib/indicators';
import { resolveIndicatorSettings } from '@/lib/indicator-settings';
import {
  DEFAULT_INDICATOR_COLOR,
  formatCustomIndicatorTitle,
  formatTechnicalIndicatorTitle,
  styleForPlot,
  type IndicatorStyleMap,
} from '@/lib/indicator-style';
import { INDICATOR_INFO, compact, formatInstrumentPrice, instrumentPrecision } from '@/lib/instruments';
import { isSecondsInterval } from '@/lib/timeframes';
import type {
  Candle,
  ChartType,
  CustomScriptInstance,
  CustomScriptPlot,
  CustomScriptPlotPoint,
  Indicator,
  IndicatorInputs,
  Interval,
  TechnicalIndicator,
} from '@/lib/types';
import type { CustomScriptState } from '@/lib/use-customScript';
import type { VhatkarResult } from '@/lib/vhatkar';

export type DataWindowRow = {
  key: string;
  label: string;
  value: string;
  hasValue: boolean;
  color?: string;
};

export type DataWindowGroup = {
  id: string;
  rows: DataWindowRow[];
};

export type DataWindowHandle = {
  positionAt: (x: number, y: number) => void;
};

function formatDataWindowBarTime(unixSec: number, timezone: 'UTC' | 'Asia/Kolkata' = 'UTC', withSeconds = false): string {
  const offsetSec = timezone === 'Asia/Kolkata' ? 19800 : 0;
  const d = new Date((unixSec + offsetSec) * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const time = withSeconds
    ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
    : `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return `${date}  ${time}`;
}

function cleanDisplaySymbol(symbol: string): string {
  return symbol.replace(/^[a-z0-9_-]+:/i, '');
}

function formatPlotNumber(value: number, symbol: string, overlay: boolean): string {
  const abs = Math.abs(value);
  if (overlay) return formatInstrumentPrice(symbol, value);
  const symPrec = instrumentPrecision(symbol);
  if (abs > 0 && abs < 1) return value.toFixed(Math.max(5, symPrec));
  if (abs >= 1000) return value.toFixed(2);
  return value.toFixed(Math.min(symPrec, 4));
}

function isDataWindowPlot(plot: CustomScriptPlot): boolean {
  if (plot.display === 'none') return false;
  return !['fill', 'background', 'barcolor'].includes(plot.style);
}

export type PreindexedIndicators = {
  techByTime: Map<TechnicalIndicator, Map<number, Record<string, number | null>>>;
  customByPlot: Map<string, Map<number, CustomScriptPlotPoint>>;
  vhatkarByTime: Map<number, VhatkarResult['bars'][number]>;
};

export function preindexDataWindowSeries(
  candles: Candle[],
  indicators: Indicator[],
  indicatorSettings: IndicatorInputs | undefined,
  customScript: CustomScriptState[],
  vhatkar: VhatkarResult | null,
): PreindexedIndicators {
  const resolved = resolveIndicatorSettings(indicatorSettings);
  const techByTime = new Map<TechnicalIndicator, Map<number, Record<string, number | null>>>();

  if (candles.length) {
    const closeValues = closes(candles);
    for (const ind of indicators) {
      if (ind === 'VHATKAR') continue;
      const byTime = new Map<number, Record<string, number | null>>();
      if (ind === 'SMA') {
        for (const pt of sma(closeValues, resolved.SMA.period)) byTime.set(pt.time, { value: pt.value });
      } else if (ind === 'EMA') {
        for (const pt of ema(closeValues, resolved.EMA.period)) byTime.set(pt.time, { value: pt.value });
      } else if (ind === 'BB') {
        const bb = bollinger(closeValues, resolved.BB.period, resolved.BB.multiplier);
        for (let i = 0; i < bb.middle.length; i++) {
          byTime.set(bb.middle[i].time, {
            middle: bb.middle[i].value,
            upper: bb.upper[i]?.value ?? null,
            lower: bb.lower[i]?.value ?? null,
          });
        }
      } else if (ind === 'RSI') {
        for (const pt of rsi(closeValues, resolved.RSI.period)) byTime.set(pt.time, { value: pt.value });
      } else if (ind === 'MACD') {
        const m = macd(closeValues, resolved.MACD.fast, resolved.MACD.slow, resolved.MACD.signal);
        for (const pt of m.line) byTime.set(pt.time, { macd: pt.value, signal: null, histogram: null });
        for (const pt of m.signal) {
          const cur = byTime.get(pt.time) ?? { macd: null, signal: null, histogram: null };
          cur.signal = pt.value;
          byTime.set(pt.time, cur);
        }
        for (const pt of m.histogram) {
          const cur = byTime.get(pt.time) ?? { macd: null, signal: null, histogram: null };
          cur.histogram = pt.value;
          byTime.set(pt.time, cur);
        }
      }
      techByTime.set(ind, byTime);
    }
  }

  const customByPlot = new Map<string, Map<number, CustomScriptPlotPoint>>();
  for (const state of customScript) {
    if (!state.result) continue;
    for (const plot of state.result.plots) {
      if (!isDataWindowPlot(plot)) continue;
      const byTime = new Map<number, CustomScriptPlotPoint>();
      for (const pt of plot.data) byTime.set(pt.time, pt);
      customByPlot.set(`${state.id}::${plot.id}`, byTime);
    }
  }

  const vhatkarByTime = new Map<number, VhatkarResult['bars'][number]>();
  if (vhatkar) {
    for (const bar of vhatkar.bars) vhatkarByTime.set(bar.time, bar);
  }

  return { techByTime, customByPlot, vhatkarByTime };
}

export function buildDataWindowGroups({
  bar,
  symbol,
  showVolume,
  indicators,
  indicatorSettings,
  indicatorStyles,
  customIndicators,
  customScript,
  vhatkar,
  vhatkarSettings,
  indicatorsHidden,
  indexed,
}: {
  bar: Candle | null;
  symbol: string;
  showVolume: boolean;
  indicators: Indicator[];
  indicatorSettings?: IndicatorInputs;
  indicatorStyles?: IndicatorStyleMap;
  customIndicators: CustomScriptInstance[];
  customScript: CustomScriptState[];
  vhatkar: VhatkarResult | null;
  vhatkarSettings: { targetLines: number; proximityATRMultiple: number };
  indicatorsHidden?: boolean;
  indexed: PreindexedIndicators;
}): DataWindowGroup[] {
  if (indicatorsHidden) return [];
  const groups: DataWindowGroup[] = [];
  const barTime = bar?.time ?? null;
  const resolved = resolveIndicatorSettings(indicatorSettings);

  if (showVolume) {
    const up = !bar || bar.close >= bar.open;
    groups.push({
      id: 'volume',
      rows: [{
        key: 'vol',
        label: 'Vol',
        value: bar ? compact(bar.volume) : '—',
        hasValue: Boolean(bar),
        color: up ? '#089981' : '#f23645',
      }],
    });
  }

  // Order mirrors Charts.Web: pane-0 overlays first, then oscillator subpanes.
  const overlayTech = indicators.filter((i): i is TechnicalIndicator => i === 'SMA' || i === 'EMA' || i === 'BB');
  const oscTech = indicators.filter((i): i is TechnicalIndicator => i === 'RSI' || i === 'MACD');

  const pushTech = (ind: TechnicalIndicator) => {
    const title = formatTechnicalIndicatorTitle(ind, resolved).full;
    const entry = barTime !== null ? indexed.techByTime.get(ind)?.get(barTime) : undefined;
    const baseColor = indicatorStyles?.[ind]?.color ?? INDICATOR_INFO[ind].color;
    if (ind === 'SMA' || ind === 'EMA') {
      const v = entry?.value;
      groups.push({
        id: `tech:${ind}`,
        rows: [{
          key: ind,
          label: title,
          value: v != null ? formatInstrumentPrice(symbol, v) : '—',
          hasValue: v != null,
          color: baseColor,
        }],
      });
    } else if (ind === 'BB') {
      const bandsColor = indicatorStyles?.['BB:bands']?.color ?? baseColor;
      groups.push({
        id: 'tech:BB',
        rows: [
          { key: 'bb-mid', label: `${title} · Basis`, value: entry?.middle != null ? formatInstrumentPrice(symbol, entry.middle) : '—', hasValue: entry?.middle != null, color: baseColor },
          { key: 'bb-up', label: `${title} · Upper`, value: entry?.upper != null ? formatInstrumentPrice(symbol, entry.upper) : '—', hasValue: entry?.upper != null, color: bandsColor },
          { key: 'bb-low', label: `${title} · Lower`, value: entry?.lower != null ? formatInstrumentPrice(symbol, entry.lower) : '—', hasValue: entry?.lower != null, color: bandsColor },
        ],
      });
    } else if (ind === 'RSI') {
      const v = entry?.value;
      groups.push({
        id: 'tech:RSI',
        rows: [{
          key: 'rsi',
          label: title,
          value: v != null ? v.toFixed(2) : '—',
          hasValue: v != null,
          color: baseColor,
        }],
      });
    } else if (ind === 'MACD') {
      const sigColor = indicatorStyles?.['MACD:signal']?.color ?? '#ff6d00';
      const histColor = indicatorStyles?.['MACD:hist']?.color ?? ((entry?.histogram ?? 0) >= 0 ? '#26a69a' : '#ef5350');
      groups.push({
        id: 'tech:MACD',
        rows: [
          { key: 'macd', label: `${title} · MACD`, value: entry?.macd != null ? formatPlotNumber(entry.macd, symbol, false) : '—', hasValue: entry?.macd != null, color: baseColor },
          { key: 'macd-sig', label: `${title} · Signal`, value: entry?.signal != null ? formatPlotNumber(entry.signal, symbol, false) : '—', hasValue: entry?.signal != null, color: sigColor },
          { key: 'macd-hist', label: `${title} · Histogram`, value: entry?.histogram != null ? formatPlotNumber(entry.histogram, symbol, false) : '—', hasValue: entry?.histogram != null, color: histColor },
        ],
      });
    }
  };

  for (const ind of overlayTech) pushTech(ind);

  const customWithState = customIndicators
    .filter(inst => !inst.hidden)
    .map(inst => ({ inst, state: customScript.find(s => s.id === inst.id) }))
    .filter(item => Boolean(item.state?.result));

  const pushCustom = ({ inst, state }: { inst: CustomScriptInstance; state: CustomScriptState | undefined }) => {
    const result = state?.result;
    if (!result) return;
    const title = formatCustomIndicatorTitle(inst, result).full;
    const rows: DataWindowRow[] = [];
    for (const plot of result.plots) {
      if (!isDataWindowPlot(plot)) continue;
      const pt = barTime !== null ? indexed.customByPlot.get(`${inst.id}::${plot.id}`)?.get(barTime) : undefined;
      const plotColor = styleForPlot(inst.style, plot.id)?.color ?? pt?.color?.slice(0, 7) ?? plot.color?.slice(0, 7) ?? inst.color ?? DEFAULT_INDICATOR_COLOR;
      const plotTitle = plot.title ?? plot.id;
      const label = plotTitle && plotTitle !== title && plotTitle !== result.title && plotTitle !== inst.name
        ? `${title} · ${plotTitle}`
        : title;
      if (plot.style === 'shape' || plot.style === 'char') {
        const present = pt != null && (pt.value === undefined || (Number.isFinite(pt.value) && pt.value !== 0));
        rows.push({
          key: `${inst.id}:${plot.id}`,
          label,
          value: present ? '1' : '0',
          hasValue: true,
          color: plotColor,
        });
        continue;
      }
      const raw = pt?.value ?? pt?.close;
      const hasValue = typeof raw === 'number' && Number.isFinite(raw);
      rows.push({
        key: `${inst.id}:${plot.id}`,
        label,
        value: hasValue ? formatPlotNumber(raw!, symbol, Boolean(result.overlay || plot.forceOverlay)) : '—',
        hasValue,
        color: plotColor,
      });
    }
    if (rows.length) groups.push({ id: `custom:${inst.id}`, rows });
  };

  for (const item of customWithState.filter(x => x.state?.result?.overlay)) pushCustom(item);

  if (indicators.includes('VHATKAR') && vhatkar) {
    const vb = barTime !== null ? indexed.vhatkarByTime.get(barTime) : undefined;
    const title = `S/R Vhatkar 4.0 ${vhatkarSettings.targetLines}, ${vhatkarSettings.proximityATRMultiple}`;
    groups.push({
      id: 'vhatkar',
      rows: [
        { key: 'vh-pivot', label: `${title} · Pivot`, value: vb?.pivot != null ? formatInstrumentPrice(symbol, vb.pivot) : '—', hasValue: vb?.pivot != null, color: '#2962ff' },
      ],
    });
  }

  for (const ind of oscTech) pushTech(ind);
  for (const item of customWithState.filter(x => !x.state?.result?.overlay)) pushCustom(item);

  return groups;
}

export const DataWindowOverlay = forwardRef<DataWindowHandle, {
  active: boolean;
  initialPoint?: { x: number; y: number } | null;
  symbol: string;
  interval: Interval;
  chartType: ChartType;
  timezone?: 'UTC' | 'Asia/Kolkata';
  bar: Candle | null;
  candles: Candle[];
  showVolume: boolean;
  indicators: Indicator[];
  indicatorSettings?: IndicatorInputs;
  indicatorStyles?: IndicatorStyleMap;
  customIndicators: CustomScriptInstance[];
  customScript: CustomScriptState[];
  vhatkar: VhatkarResult | null;
  vhatkarSettings: { targetLines: number; proximityATRMultiple: number };
  indicatorsHidden?: boolean;
}>(function DataWindowOverlay(props, ref) {
  const elRef = useRef<HTMLDivElement>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(props.initialPoint ?? null);

  const applyPosition = (x: number, y: number) => {
    lastPointRef.current = { x, y };
    const el = elRef.current;
    const wrap = el?.parentElement;
    if (!el || !wrap) return;
    const margin = 14;
    const wrapW = wrap.clientWidth;
    const wrapH = wrap.clientHeight;
    const w = el.offsetWidth || 360;
    const h = el.offsetHeight || 180;
    let left = x + margin;
    if (left + w > wrapW - 4) left = x - margin - w;
    if (left < 4) left = 4;
    let top = y - h / 2;
    if (top < 4) top = 4;
    if (top + h > wrapH - 4) top = Math.max(4, wrapH - h - 4);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  };

  useImperativeHandle(ref, () => ({ positionAt: applyPosition }));

  useLayoutEffect(() => {
    if (!props.active) return;
    const pt = lastPointRef.current ?? props.initialPoint;
    if (pt) applyPosition(pt.x, pt.y);
  });

  const indexed = useMemo(
    () => preindexDataWindowSeries(props.candles, props.indicators, props.indicatorSettings, props.customScript, props.vhatkar),
    [props.candles, props.indicators, props.indicatorSettings, props.customScript, props.vhatkar],
  );

  if (!props.active) return null;

  const bar = props.bar;
  const withSec = isSecondsInterval(props.interval) || props.chartType === 'ticks';
  const fmt = (v: number) => formatInstrumentPrice(props.symbol, v);
  const change = bar ? bar.close - bar.open : null;
  const groups = buildDataWindowGroups({
    bar,
    symbol: props.symbol,
    showVolume: props.showVolume,
    indicators: props.indicators,
    indicatorSettings: props.indicatorSettings,
    indicatorStyles: props.indicatorStyles,
    customIndicators: props.customIndicators,
    customScript: props.customScript,
    vhatkar: props.vhatkar,
    vhatkarSettings: props.vhatkarSettings,
    indicatorsHidden: props.indicatorsHidden,
    indexed,
  });

  return (
    <div ref={elRef} className="lg-data-window data-window--active" data-testid="chart-data-window" aria-hidden="false">
      <div className="lg-dw-header">
        <span className="lg-dw-symbol">{cleanDisplaySymbol(props.symbol)}</span>
        <span className="lg-dw-bar">{bar ? formatDataWindowBarTime(bar.sourceTime ?? bar.time, props.timezone ?? 'UTC', withSec) : ''}</span>
      </div>
      {bar && (
        <div className="lg-dw-ohlc">
          <span>O <b>{fmt(bar.open)}</b></span>
          <span>H <b>{fmt(bar.high)}</b></span>
          <span>L <b>{fmt(bar.low)}</b></span>
          <span>C <b>{fmt(bar.close)}</b></span>
          {change !== null && (
            <span className={'lg-dw-chg' + (change > 0 ? ' lg-dw-up' : change < 0 ? ' lg-dw-down' : '')}>
              &Delta; <b>{change > 0 ? '+' : ''}{fmt(change)}</b>
            </span>
          )}
        </div>
      )}
      <div className="lg-dw-section-title">Indicators</div>
      <div className="lg-dw-separator" />
      <div className="lg-dw-rows">
        {groups.length === 0 && <div className="lg-dw-empty">No indicators</div>}
        {groups.map((group, gi) => (
          <div key={group.id} className="lg-dw-group">
            {gi > 0 && <div className="lg-dw-sep" />}
            {group.rows.map(row => (
              <div key={row.key} className="lg-dw-row" data-testid="data-window-row">
                <span className="lg-dw-name">{row.label}</span>
                <span className={'lg-dw-val' + (row.hasValue ? '' : ' lg-dw-na')}>
                  {row.color && <span className="lg-dw-dot" style={{ background: row.color }} />}
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
});
