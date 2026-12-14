'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { marketExpired } from '@/lib/markets';
import { intervalMinutes, intervalLabel, intervalChoices, intervalEnd, isSecondsInterval } from '@/lib/timeframes';
import { Activity, ChevronDown, Code, Eye, EyeOff, Maximize, PanelRightClose, PanelRightOpen, Settings, X } from 'lucide-react';
import { INDICATOR_INFO, formatInstrumentPrice, formatPipSpread, instrument } from '@/lib/instruments';
import { useMarket } from '@/lib/hooks';
import type { UseMarket } from '@/lib/market-hooks';
import type { Candle, ChartSlot, Drawing, FeedMode, Indicator, TechnicalIndicator, Tool, Workspace } from '@/lib/types';
import { resolveIndicatorSettings } from '@/lib/indicator-settings';
import type { CrosshairSync } from '@/lib/chart-sync';
import { TradingChart, type ChartHandle } from './chart';
import { IconButton, InstrumentIcon } from './ui';
import { calculateVhatkar, DEFAULT_VHATKAR } from '@/lib/vhatkar';
import { VhatkarSettings } from './vhatkar-settings';
import { IndicatorStyleDialog, TechnicalIndicatorStyleDialog } from './indicator-style-dialog';
import {
  CHIP_KEY,
  chipColor,
  DEFAULT_INDICATOR_COLOR,
  formatCustomIndicatorTitle,
  formatTechnicalIndicatorTitle,
  type PlotStyleOverride,
} from '@/lib/indicator-style';
import { ColorChipDot } from './color-picker';
import { DataWindowOverlay, type DataWindowHandle } from './data-window';
import { useCustomIndicators, type CustomScriptState } from '@/lib/use-customScript';
import { CustomScriptInputsDialog } from './customScript-inputs';
import { PRICE_CHART_TYPES, PROFILE_CHART_TYPES, CHART_TYPE_CHOICES } from '@/lib/chart-styles';
import { DEFAULT_CHART_STYLE, priceChartData, chartBoxSize } from '@/lib/price-charts';
import { footprintData, sessionProfileData } from '@/lib/chart-profiles';
import { useChartTrades } from '@/lib/use-chart-trades';
import { ChartStyleSettingsDialog } from './chart-style-settings';
import type { ChartContext } from '@/lib/chart-context';
import type { StrategyRuntime } from '@/lib/strategy-runtime';
import { useStrategyBacktests } from '@/lib/use-strategy-backtests';
import { createFeatureEventTracker, recordFeatureEventOnce } from '@/lib/feature-analytics';

type Props = {
  config: ChartSlot; index: number; active: boolean; compact: boolean; mode: FeedMode;
  strategyRuntime: StrategyRuntime;
  primaryMarket: UseMarket; replayIndex: number | null;
  historyPaused?: boolean;
  replayCandles?: Candle[]; replaySelecting?: boolean; onReplaySelect?: (time: number) => void;
  drawings: Drawing[]; tool: Tool; selected: string | null; overlay: React.ReactNode;
  bus: CrosshairSync; sidebar: boolean; onSidebar: () => void;
  onActivate: (id: string) => void; onSymbolSearch: (id: string) => void;
  onPatch: (id: string, value: Partial<Omit<ChartSlot, 'id'>>) => void;
  onDrawings: (drawings: Drawing[]) => void; onSelect: (id: string | null) => void; onComplete: () => void;
  onPaper: (side: 'buy' | 'sell') => void; onHandle: (id: string, handle: ChartHandle | null) => void;
  onEditCustomScript: (scriptId: string) => void;
  onStrategySelect?: (strategyId: string) => void;
  drawingSettings: Pick<Workspace, 'drawingMagnet' | 'drawingsLocked' | 'drawingsHidden' | 'referenceStyle' | 'paper' | 'paperLive'>;
  drawingDefaults?: Workspace['drawingDefaults']; magnetMode?: Workspace['drawingMagnetMode'];
  onEditDrawing: (id: string) => void; onDrawingError: (message: string) => void;
  cursorMode?: Workspace['cursorMode']; snapToIndicators?: boolean; theme?: Workspace['theme']; indicatorsHidden?: boolean; positionsHidden?: boolean;
  indicatorsLocked?: boolean; valuesOnLongPress?: boolean;
  drawingSync?: Workspace['drawingSync']; layoutId?: string;
  lockedCursorTime?: number | null; onContextMenu?: (context: ChartContext) => void;
};

const EMPTY: Candle[] = [];

export function ChartPane(props: Props) {
  const { config, active, compact, index } = props;
  const secondary = useMarket(config.symbol, config.interval, props.mode, !active);
  const market = active ? props.primaryMarket.data ? props.primaryMarket : secondary.data ? secondary : props.primaryMarket : secondary;
  const chart = useRef<ChartHandle>(null);
  const dataWindowRef = useRef<DataWindowHandle>(null);
  const analyticsChartKey = useMemo(() => JSON.stringify([config.symbol, config.interval, config.chartType]), [config.symbol, config.interval, config.chartType]);
  const loadMeasurement = useRef({ key: analyticsChartKey, start: Date.now() });
  const loadTracker = useRef(createFeatureEventTracker());
  if (loadMeasurement.current.key !== analyticsChartKey) loadMeasurement.current = { key: analyticsChartKey, start: Date.now() };
  useEffect(() => {
    if (active && props.mode === 'live' && props.replayIndex === null) loadTracker.current.recordOnce('chart_load_started', analyticsChartKey);
  }, [active, props.mode, props.replayIndex, analyticsChartKey]);
  const header = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [hover, setHover] = useState<Candle | null>(null);
  const [dataWindow, setDataWindow] = useState<{ active: boolean; sticky: boolean; point: { x: number; y: number } | null }>({
    active: false,
    sticky: false,
    point: null,
  });
  const [vhatkarSettingsOpen, setVhatkarSettingsOpen] = useState(false);
  const [customScriptSettingsOpen, setCustomScriptSettingsOpen] = useState<string | null>(null);
  const [customStyleOpen, setCustomStyleOpen] = useState<string | null>(null);
  const [technicalStyleOpen, setTechnicalStyleOpen] = useState<TechnicalIndicator | null>(null);
  const [styleSettingsOpen, setStyleSettingsOpen] = useState(false);
  const [subpaneHosts, setSubpaneHosts] = useState<Record<string, HTMLElement>>({});
  const technicalSettings = resolveIndicatorSettings(config.indicatorSettings);
  const indicatorStyles = config.indicatorStyles;
  const styleChipColor = (indicator: TechnicalIndicator) => indicatorStyles?.[indicator]?.color ?? INDICATOR_INFO[indicator].color ?? DEFAULT_INDICATOR_COLOR;
  const publishCrosshair = useCallback((time: number | null) => props.bus.publish(config.id, time), [props.bus, config.id]);
  const data = props.replayIndex !== null && props.replayCandles ? props.replayCandles : market.data?.candles ?? EMPTY;
  const sourceCandles = useMemo(() => props.replayIndex !== null && !props.replaySelecting ? data.slice(0, props.replayIndex + 1) : data, [data, props.replayIndex, props.replaySelecting]);
  const strategyCandles = useMemo(() => props.replayIndex !== null ? data.slice(0, props.replayIndex + 1) : data, [data, props.replayIndex]);
  const strategyStates = useStrategyBacktests(props.strategyRuntime, props.layoutId, config.id, config.symbol, config.interval, props.replayIndex !== null, config.customStrategies ?? [], strategyCandles);
  const strategyVisibility = JSON.stringify((config.customStrategies ?? []).map(strategy => [strategy.id, strategy.name, strategy.hidden]));
  const strategyResults = useMemo(() => strategyStates.flatMap(state => {
    const attached = config.customStrategies?.find(strategy => strategy.id === state.id);
    return state.result && attached && !attached.hidden && !props.indicatorsHidden ? [{ id: state.id, name: attached.name, result: state.result }] : [];
  }), [strategyStates, strategyVisibility, props.indicatorsHidden]); // eslint-disable-line react-hooks/exhaustive-deps
  const styleKey = JSON.stringify(config.chartStyleSettings ?? DEFAULT_CHART_STYLE);
  const chartStyle = useMemo(() => ({ ...DEFAULT_CHART_STYLE, ...config.chartStyleSettings }), [styleKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const priceBased = PRICE_CHART_TYPES.includes(config.chartType), profileType = PROFILE_CHART_TYPES.includes(config.chartType), tapeType = config.chartType === 'ticks';
  const step = intervalMinutes(config.interval) * 60;
  const priceDisplay = useMemo(() => { try { return { candles: priceBased ? priceChartData(sourceCandles, config.chartType, chartStyle, step) : sourceCandles, error: null }; } catch (e) { return { candles: EMPTY, error: e instanceof Error ? e.message : 'Could not build price bars' }; } }, [sourceCandles, priceBased, config.chartType, chartStyle, step]);
  const candles = priceDisplay.candles;
  function recordChartReady() {
    if (props.mode !== 'live' || props.replayIndex !== null || market.error || !candles.length) return;
    recordFeatureEventOnce('chart_ready', analyticsChartKey);
    if (active) {
      const elapsed = Math.max(0, Date.now() - loadMeasurement.current.start);
      loadTracker.current.recordOnce('chart_load_completed', analyticsChartKey, { load_bucket: elapsed < 1000 ? 'under_1s' : elapsed < 3000 ? '1_to_3s' : elapsed < 8000 ? '3_to_8s' : 'over_8s' });
    }
  }
  const tape = useChartTrades(config.symbol, (sourceCandles[0]?.time ?? 0) * 1000, ((sourceCandles.at(-1)?.time ?? 0) + step) * 1000, props.mode === 'live' && (config.chartType === 'volume-footprint' || config.chartType === 'session-volume-profile' || config.chartType === 'ticks') && sourceCandles.length > 0, props.replayIndex !== null);
  const profileDisplay = useMemo(() => { try { return { bars: config.chartType === 'volume-footprint' ? footprintData(sourceCandles, tape.trades, chartStyle, step) : config.chartType === 'tpo' || config.chartType === 'session-volume-profile' ? sessionProfileData(sourceCandles, tape.trades, chartStyle, config.chartType, step, config.timezone === 'Asia/Kolkata' ? 19800 : 0) : undefined, error: null }; } catch (e) { return { bars: undefined, error: e instanceof Error ? e.message : 'Could not build price profile' }; } }, [sourceCandles, tape.trades, chartStyle, config.chartType, config.timezone, step]);
  const customScript = useCustomIndicators(config.customIndicators ?? [], candles, config.symbol, config.interval);
  useEffect(() => {
    if (!active || props.mode !== 'live') return;
    if (market.error) loadTracker.current.recordOnce('chart_load_failed', analyticsChartKey + ':' + market.error);
    for (const state of customScript) if (state.error) loadTracker.current.recordOnce('customScript_compile_failed', analyticsChartKey + ':' + state.id + ':' + state.error);
    for (const state of strategyStates) if (state.error) loadTracker.current.recordOnce('backtest_failed', analyticsChartKey + ':' + state.id + ':' + state.error);
  }, [active, props.mode, analyticsChartKey, market.error, customScript, strategyStates]);
  const customPlots = useMemo(() => customScript.flatMap(state => state.result ? [{ instanceId: state.id, result: state.result }] : []), [customScript]);
  const customScriptEditing = config.customIndicators?.find(instance => instance.id === customScriptSettingsOpen);
  const customScriptEditingResult = customScript.find(state => state.id === customScriptSettingsOpen)?.result;
  const vhatkarEnabled = config.indicators.includes('VHATKAR');
  const settings = config.vhatkar ?? DEFAULT_VHATKAR;
  const confirmed = props.replayIndex !== null || props.mode === 'demo' || intervalEnd(candles.at(-1)?.time ?? Infinity, config.interval) <= (market.data?.fetchedAt ?? 0) / 1000;
  const vhatkar = useMemo(() => vhatkarEnabled ? calculateVhatkar(candles, config.interval, config.symbol, settings, confirmed) : null, [vhatkarEnabled, candles, config.interval, config.symbol, settings.targetLines, settings.proximityATRMultiple, settings.showSidewaysRange, settings.showPerformanceTable, settings.session, confirmed]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibleHover = hover && candles.some(candle => candle.time === hover.time) ? hover : null;
  const marketQuote = market.quote ?? market.data?.quotes.find(q => q.symbol === config.symbol);
  const replayBar = candles.at(-1);
  const quote = props.replayIndex !== null && replayBar ? { symbol: config.symbol, price: replayBar.close, bid: replayBar.close, ask: replayBar.close, open: replayBar.open, high: replayBar.high, low: replayBar.low, volume: replayBar.volume, change: replayBar.close - replayBar.open } : marketQuote;
  const legend = visibleHover ?? candles.at(-1);
  const item = instrument(config.symbol), label = config.interval === '1440' ? '1D' : intervalLabel(config.interval, isSecondsInterval(config.interval, item.market?.provider));
  const referenceGold = !compact && config.symbol === 'XAUUSD' && props.mode === 'demo' && !!props.drawingSettings.referenceStyle;
  const referenceTetherGold = config.symbol === 'XAUTUSD.P' && props.mode === 'demo' && !!props.drawingSettings.referenceStyle;
  const stale = !market.data || !!market.error || Date.now() - market.data.fetchedAt > 45000;
  const expired = market.streamStatus === 'expired' || marketExpired(item.market);
  const option = item.market?.type === 'option';
  const feedLabel = expired ? 'Expired' : props.mode === 'demo' ? 'snapshot' : market.streamStatus === 'live' ? 'Real-time' : market.streamStatus === 'live-quotes' ? 'Live quotes' : market.streamStatus === 'offline' ? 'Offline' : market.streamStatus === 'polling' ? 'Polling · 15s' : market.streamStatus === 'reconnecting' ? 'Reconnecting' : 'Waiting for data';

  useEffect(() => {
    props.onHandle(config.id, chart.current);
    return () => props.onHandle(config.id, null);
  }, [config.id, props.onHandle]);
  useEffect(() => props.bus.subscribe(config.id, time => chart.current?.syncCrosshair(time)), [props.bus, config.id]);
  useEffect(() => { setHover(null); }, [config.symbol, config.interval, props.replayIndex, props.replaySelecting]);
  useEffect(() => {
    if (compact || !header.current) { setHeaderHeight(0); return; }
    const element = header.current;
    const measure = () => setHeaderHeight(element.getBoundingClientRect().height);
    measure(); const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, [compact]);

  function toggleIndicator(indicator: Indicator) {
    if (props.indicatorsLocked) return;
    props.onPatch(config.id, { indicators: config.indicators.includes(indicator) ? config.indicators.filter(i => i !== indicator) : [...config.indicators, indicator] });
  }

  const techIndicators = config.indicators.filter((indicator): indicator is TechnicalIndicator => indicator !== 'VHATKAR');
  const customIndicatorsList = config.customIndicators ?? [];
  const customStrategiesList = config.customStrategies ?? [];
  const indicatorsFolded = Boolean(config.indicatorsFolded);
  const totalIndicatorCount = (config.showVolume ? 1 : 0) + techIndicators.length + customIndicatorsList.length + customStrategiesList.length + (vhatkar ? 1 : 0);

  // All attached subpane owner keys (including scripts currently re-compiling)
  // so TradingChart never discards saved oscillator heights mid-compile.
  const activePaneOwnerKeys = useMemo(() => {
    const keys: string[] = [];
    if (config.showVolume && config.volumeOverlay === false) keys.push('volume');
    if (config.indicators.includes('RSI')) keys.push('tech:RSI');
    if (config.indicators.includes('MACD')) keys.push('tech:MACD');
    for (const inst of config.customIndicators ?? []) keys.push('script:' + inst.id);
    return keys;
  }, [config.showVolume, config.volumeOverlay, config.indicators, config.customIndicators]);

  const handlePaneHeightsChange = useCallback((paneHeights: Record<string, number>) => {
    props.onPatch(config.id, { paneHeights });
  }, [config.id, props.onPatch]);

  const handleSubpaneHostsChange = useCallback((next: Record<string, HTMLElement>) => {
    setSubpaneHosts(prev => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (prevKeys.length === nextKeys.length && nextKeys.every(k => prev[k] === next[k])) return prev;
      return next;
    });
  }, []);

  const resolveSubpaneHost = (ownerKey: string): HTMLElement | undefined => {
    const el = subpaneHosts[ownerKey];
    return el && el.isConnected ? el : undefined;
  };

  const handleDataWindowChange = useCallback((next: { active: boolean; sticky: boolean; point?: { x: number; y: number } }) => {
    setDataWindow(prev => ({ active: next.active, sticky: next.sticky, point: next.point ?? prev.point }));
  }, []);

  const handleDataWindowMove = useCallback((point: { x: number; y: number }) => {
    dataWindowRef.current?.positionAt(point.x, point.y);
  }, []);

  const Heading = active ? 'h1' : 'h2';
  const fmt = (value: number) => formatInstrumentPrice(config.symbol, value);
  const advancedName = CHART_TYPE_CHOICES.find(c => c.value === config.chartType)?.label;
  const advancedError = priceDisplay.error ?? profileDisplay.error ?? tape.error;
  const advancedSummary = priceBased ? config.chartType === 'line-break' ? chartStyle.breakLines + ' lines · close-based' : 'Box ' + fmt(chartBoxSize(sourceCandles, chartStyle)) + ' · close-based'
    : config.chartType === 'tpo' ? Math.max(chartStyle.tpoMinutes, intervalMinutes(config.interval)) + ' min periods · candle ranges'
    : config.chartType === 'ticks' ? tape.loading ? 'Loading recorded ticks…' : tape.trades.length ? tape.trades.length.toLocaleString() + ' ticks' + (tape.data?.limited ? ' · window limited' : '') : 'No recorded ticks available in this window'
    : tape.loading ? 'Loading exchange trades…' : tape.trades.length ? tape.trades.length.toLocaleString() + ' exchange trades · partial history' + (config.chartType === 'volume-footprint' ? ' · Sell | Buy' : '') : 'No exchange trades available in this window';

  return <section className={`chart-pane ${compact ? 'compact-pane' : ''}`} data-stream-status={market.streamStatus} data-stream-transport={market.streamTransport} role="group" aria-label={`Chart ${index + 1} — ${config.symbol}`} tabIndex={0} data-testid="chart-pane" data-chart-id={config.id} data-active={active} onFocus={() => props.onActivate(config.id)} onPointerDownCapture={() => props.onActivate(config.id)}>
    <div ref={header} className="chart-header">
      <div className="chart-title-row">
        <InstrumentIcon symbol={config.symbol} tiny />
        <Heading>{item.chartName ?? `${item.name} / U.S. Dollar`} <span>· {['1', '5', '15'].includes(config.interval) ? config.interval : label} · {item.exchange ?? (item.pair ? 'Kraken' : 'SAMPLE')}</span></Heading>
        {config.chartType === 'heikin-ashi' && <span className="chart-derived-note" title="Heikin Ashi chart prices are derived. Quotes and indicators use original exchange candles.">Heikin Ashi</span>}
        {!referenceTetherGold && <span className="instrument-flag" />}
        <span className={'market-open-chip' + (expired || item.market?.assetClass === 'equity' && market.data?.marketState?.open === false ? ' closed' : '')}><i />{props.mode === 'demo' ? 'Snapshot' : expired ? 'Expired' : item.market?.assetClass === 'equity' ? market.data?.marketState ? market.data.marketState.open ? 'Open' : 'Closed' : 'Session pending' : 'Open'}</span>
        <span className={`feed-cadence-chip ${props.mode === 'live' ? 'live-feed' : ''}`}>{feedLabel}</span>
        {props.mode === 'demo' && <span className="sample-feed-chip">Sample data</span>}
        {compact && <div className="pane-selectors"><button aria-label={`Change symbol for chart ${index + 1}`} title="Change this chart's symbol" onClick={() => props.onSymbolSearch(config.id)}><ChevronDown size={13} /></button><select aria-label={`Timeframe for chart ${index + 1}`} value={config.interval} onChange={e => props.onPatch(config.id, { interval: e.target.value as ChartSlot['interval'] })}>{intervalChoices(config.interval, undefined, undefined, item.market?.provider).map(i => <option key={i.value} value={i.value}>{i.label}</option>)}</select></div>}
        <div className="chart-heading-actions"><span className={!active ? 'inactive-pane-control' : ''}><IconButton icon={props.sidebar ? PanelRightClose : PanelRightOpen} label="Toggle watchlist panel" onClick={props.onSidebar} /></span><IconButton icon={Maximize} label={compact ? `Fit chart ${index + 1} to data` : 'Fit chart to data'} onClick={() => chart.current?.fit()} /></div>
      </div>

      <div className={`ohlc-row ${legend ? legend.close >= legend.open ? 'positive' : 'negative' : ''}`}>{legend ? <><span>O<b>{fmt(legend.open)}</b></span><span>H<b>{fmt(legend.high)}</b></span><span>L<b>{fmt(legend.low)}</b></span><span>C<b>{fmt(legend.close)}</b></span><span>{legend.close >= legend.open ? '+' : ''}{fmt(legend.close - legend.open)} ({(legend.open > 0 ? (legend.close / legend.open - 1) * 100 : 0).toFixed(2)}%)</span></> : <span>{market.loading ? 'Loading price history…' : option ? 'No traded candles available for this contract' : 'No price history available'}</span>}</div>

      {(priceBased || profileType || tapeType) && <div className="advanced-chart-legend" data-testid="advanced-chart-legend"><strong>{advancedName}</strong><span>{advancedSummary}</span><button aria-label={advancedName + ' settings'} title="Chart style settings" onClick={() => setStyleSettingsOpen(true)}><Settings size={14} /></button>{advancedError && <span className="form-error" role="alert">{advancedError}</span>}</div>}

      <div className="chart-order-row">
        <button className="quote-box sell" title={option ? 'Option charts support analysis; paper option execution is not available.' : props.mode === 'live' ? 'Open sell order ticket' : 'Open paper trading'} disabled={!quote || stale || expired || option || props.replayIndex !== null} onClick={() => props.onPaper('sell')}><strong>{quote ? fmt(quote.bid ?? quote.price) : '—'}</strong><span>SELL</span></button>
        <span className="quote-currency">{quote?.bid && quote.ask ? formatPipSpread(config.symbol, quote.bid, quote.ask) : item.quoteCurrency ?? 'USD'}</span>
        <button className="quote-box buy" title={option ? 'Option charts support analysis; paper option execution is not available.' : props.mode === 'live' ? 'Open buy order ticket' : 'Open paper trading'} disabled={!quote || stale || expired || option || props.replayIndex !== null} onClick={() => props.onPaper('buy')}><strong>{quote ? fmt(quote.ask ?? quote.price) : '—'}</strong><span>BUY</span></button>
        <span className={`mode-label ${props.mode === 'demo' ? 'demo' : ''}`}>{props.replayIndex !== null ? 'HISTORICAL REPLAY' : props.mode === 'demo' ? 'SAMPLE DATA' : `LIVE · ${feedLabel.toUpperCase()}`}</span>
      </div>

      {compact && <div className="pane-crosshair-readout"><span>{active ? 'Selected chart' : `Chart ${index + 1}`}</span>{hover && <time data-testid="crosshair-readout" dateTime={new Date((hover.sourceTime ?? hover.time) * 1000).toISOString()}>{new Date(hover.time * 1000).toLocaleString('en-GB', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} UTC</time>}</div>}

      <div className="indicator-legends-row">
      <div className={'indicator-legends-stack' + (indicatorsFolded ? ' lg-folded' : '')} data-testid="indicator-legends-stack">
        {config.showVolume && (() => {
          const volumeChip = (
            <div className={`lg-chip volume-legend ${props.indicatorsHidden ? 'lg-chip--hidden indicator-hidden' : ''}`} data-testid="volume-legend">
              <span className="lg-chip-label"><span className="lg-chip-name">{referenceTetherGold ? 'Vol · Ticks' : 'Vol'}</span></span>
              {props.indicatorsHidden && <EyeOff size={13} />}
              <span className="lg-chip-controls">
                <button aria-label="Toggle Volume pane mode" title={config.volumeOverlay === false ? 'Overlay Volume on price chart' : 'Show Volume in separate pane'} disabled={props.indicatorsLocked} onClick={() => props.onPatch(config.id, { volumeOverlay: config.volumeOverlay === false })}><Settings size={13} /></button>
                <button className="lg-chip-remove" aria-label="Remove Volume indicator" title="Remove Volume" disabled={props.indicatorsLocked} onClick={() => props.onPatch(config.id, { showVolume: false })}><X size={13} /></button>
              </span>
            </div>
          );
          const volumeHost = config.volumeOverlay === false ? resolveSubpaneHost('volume') : undefined;
          return volumeHost
            ? createPortal(<div className={'lg-pane-strip' + (indicatorsFolded ? ' lg-folded' : '')} data-testid="subpane-legend-strip">{volumeChip}</div>, volumeHost)
            : volumeChip;
        })()}

        <div className="technical-indicator-legends">
          {techIndicators.map(indicator => {
            const formatted = formatTechnicalIndicatorTitle(indicator, technicalSettings);
            const currentStyle = indicatorStyles?.[indicator];
            const dotColor = styleChipColor(indicator);
            const subpaneHost = (indicator === 'RSI' || indicator === 'MACD') ? resolveSubpaneHost('tech:' + indicator) : undefined;
            const chip = (
              <div key={indicator} className={`lg-chip technical-indicator-legend ${props.indicatorsHidden ? 'lg-chip--hidden indicator-hidden' : ''}`}>
                <ColorChipDot
                  ariaLabel={`Pick ${indicator} legend chip color`}
                  disabled={props.indicatorsLocked}
                  color={dotColor}
                  slots={{ opacity: true, lineWidth: true }}
                  value={{ color: dotColor, opacity: currentStyle?.opacity ?? 1, lineWidth: currentStyle?.lineWidth ?? 1 }}
                  onChange={patch => {
                    if (props.indicatorsLocked) return;
                    props.onPatch(config.id, {
                      indicatorStyles: {
                        ...config.indicatorStyles,
                        [indicator]: {
                          ...currentStyle,
                          color: patch.color,
                          opacity: patch.opacity ?? currentStyle?.opacity ?? 1,
                          lineWidth: patch.lineWidth ?? currentStyle?.lineWidth ?? 1,
                        },
                      },
                    });
                  }}
                />
                <button type="button" className="lg-chip-label" disabled={props.indicatorsLocked} title="Click to edit indicator settings" onClick={() => setTechnicalStyleOpen(indicator)}>
                  <span className="lg-chip-name">{formatted.name}</span>
                  {formatted.lengths && <span className="lg-chip-sets">{formatted.lengths}</span>}
                </button>
                {props.indicatorsHidden && <EyeOff size={13} />}
                <span className="lg-chip-controls">
                  <button aria-label={`Configure ${indicator} indicator`} title="Indicator settings" disabled={props.indicatorsLocked} onClick={() => setTechnicalStyleOpen(indicator)}><Settings size={13} /></button>
                  <button className="lg-chip-remove" aria-label={`Remove ${indicator} indicator`} title={`Remove ${INDICATOR_INFO[indicator].name}`} disabled={props.indicatorsLocked} onClick={() => toggleIndicator(indicator)}><X size={13} /></button>
                </span>
              </div>
            );
            return subpaneHost
              ? createPortal(<div key={indicator} className={'lg-pane-strip' + (indicatorsFolded ? ' lg-folded' : '')} data-testid="subpane-legend-strip">{chip}</div>, subpaneHost)
              : chip;
          })}
        </div>

        <div className="customScript-indicator-legends">
          {customIndicatorsList.map(instance => {
            const state = customScript.find(item => item.id === instance.id);
            const formatted = formatCustomIndicatorTitle(instance, state?.result);
            const resolvedChipColor = chipColor(instance) ?? state?.result?.plots.find(plot => plot.color)?.color?.slice(0, 7);
            const styleable = (state?.result?.plots ?? []).filter(p => !['fill', 'background', 'barcolor'].includes(p.style));
            const singlePlot = styleable.length === 1 ? styleable[0] : null;
            const subpaneHost = state?.result && !state.result.overlay ? resolveSubpaneHost('script:' + instance.id) : undefined;
            const chip = (
              <div
                key={instance.id}
                className={`lg-chip customScript-indicator-legend ${instance.hidden || props.indicatorsHidden ? 'lg-chip--hidden' : ''}`}
                data-testid="customScript-indicator"
                data-script-id={instance.scriptId}
                data-bars={state?.result?.bars ?? 0}
                data-last-time={state?.result?.plots[0]?.data.at(-1)?.time ?? ''}
              >
                <ColorChipDot
                  ariaLabel={`Pick ${instance.name} legend chip color`}
                  disabled={props.indicatorsLocked}
                  color={resolvedChipColor}
                  slots={singlePlot ? { opacity: true, lineWidth: true } : {}}
                  value={{
                    color: resolvedChipColor ?? DEFAULT_INDICATOR_COLOR,
                    opacity: singlePlot ? (instance.style?.[singlePlot.id]?.opacity ?? 1) : undefined,
                    lineWidth: singlePlot ? (instance.style?.[singlePlot.id]?.lineWidth ?? singlePlot.width ?? 1) : undefined,
                  }}
                  onChange={patch => {
                    if (props.indicatorsLocked) return;
                    const nextStyle = {
                      ...instance.style,
                      [CHIP_KEY]: { color: patch.color },
                      ...(singlePlot ? {
                        [singlePlot.id]: {
                          ...instance.style?.[singlePlot.id],
                          color: patch.color,
                          ...(patch.opacity != null ? { opacity: patch.opacity } : {}),
                          ...(patch.lineWidth != null ? { lineWidth: patch.lineWidth } : {}),
                        },
                      } : {}),
                    };
                    props.onPatch(config.id, {
                      customIndicators: config.customIndicators!.map(value =>
                        value.id === instance.id ? { ...value, color: patch.color, style: nextStyle } : value,
                      ),
                    });
                  }}
                />
                <button type="button" className="lg-chip-label" disabled={props.indicatorsLocked || !state?.result} title="Click to edit indicator settings" onClick={() => setCustomStyleOpen(instance.id)}>
                  <span className="lg-chip-name">{formatted.name}</span>
                  {formatted.lengths && <span className="lg-chip-sets">{formatted.lengths}</span>}
                </button>
                {instance.hidden && (
                  <button
                    type="button"
                    className="lg-chip-hidden-eye"
                    title="Show"
                    aria-label={'Show ' + instance.name}
                    disabled={props.indicatorsLocked}
                    onClick={() => props.onPatch(config.id, { customIndicators: config.customIndicators!.map(value => value.id === instance.id ? { ...value, hidden: false } : value) })}
                  >
                    <EyeOff size={13} />
                  </button>
                )}
                {state?.loading && !state?.result && <small className="muted">…</small>}
                {state?.error && <span className="customScript-runtime-error" role="alert">{state.error}</span>}
                <span className="lg-chip-controls">
                  <button title="Source code" aria-label={'View source for ' + instance.name} onClick={() => props.onEditCustomScript(instance.scriptId)}><Code size={13} /></button>
                  <button title="Hide / show" aria-label={'Toggle ' + instance.name + ' visibility'} disabled={props.indicatorsLocked} onClick={() => props.onPatch(config.id, { customIndicators: config.customIndicators!.map(value => value.id === instance.id ? { ...value, hidden: !value.hidden } : value) })}>{instance.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                  <button title="Settings" aria-label={'Configure ' + instance.name} disabled={props.indicatorsLocked || !state?.result} onClick={() => setCustomStyleOpen(instance.id)}><Settings size={13} /></button>
                  <button className="lg-chip-remove" title="Remove" aria-label={'Remove ' + instance.name} disabled={props.indicatorsLocked} onClick={() => props.onPatch(config.id, { customIndicators: config.customIndicators!.filter(value => value.id !== instance.id) })}><X size={13} /></button>
                </span>
              </div>
            );
            return subpaneHost
              ? createPortal(<div key={instance.id} className={'lg-pane-strip' + (indicatorsFolded ? ' lg-folded' : '')} data-testid="subpane-legend-strip">{chip}</div>, subpaneHost)
              : chip;
          })}
        </div>

        <div className="customScript-strategy-legends">
          {customStrategiesList.map(strategy => (
            <div key={strategy.id} className={`lg-chip customScript-strategy-legend ${strategy.hidden ? 'lg-chip--hidden' : ''}`} data-testid="chart-strategy" data-strategy-id={strategy.id}>
              <button className="lg-chip-label strategy-title" aria-label={'Test ' + strategy.name + ' strategy'} onClick={() => props.onStrategySelect?.(strategy.id)}><Activity size={13} /><span className="lg-chip-name">{strategy.name}</span></button>
              {strategyStates.find(state => state.id === strategy.id)?.loading && <small className="muted">…</small>}
              {strategyStates.find(state => state.id === strategy.id)?.error && <span className="customScript-runtime-error" role="alert">{strategyStates.find(state => state.id === strategy.id)?.error}</span>}
              <span className="lg-chip-controls">
                <button title={strategy.hidden ? 'Show strategy signals' : 'Hide strategy signals'} aria-label={(strategy.hidden ? 'Show ' : 'Hide ') + strategy.name + ' strategy signals'} disabled={props.indicatorsLocked} onClick={() => props.onPatch(config.id, { customStrategies: config.customStrategies!.map(value => value.id === strategy.id ? { ...value, hidden: !value.hidden } : value) })}>{strategy.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                <button title="Source code" aria-label={'View strategy source for ' + strategy.name} onClick={() => props.onEditCustomScript(strategy.scriptId)}><Code size={13} /></button>
                <button className="lg-chip-remove" title="Remove from chart" aria-label={'Remove ' + strategy.name + ' strategy from chart'} disabled={props.indicatorsLocked} onClick={() => props.onPatch(config.id, { customStrategies: config.customStrategies!.filter(value => value.id !== strategy.id) })}><X size={13} /></button>
              </span>
            </div>
          ))}
        </div>

        {vhatkar && (
          <div className={`lg-chip vhatkar-legend ${props.indicatorsHidden ? 'lg-chip--hidden indicator-hidden' : ''}`} data-testid="vhatkar-legend">
            <button type="button" className="lg-chip-label" disabled={props.indicatorsLocked} title="Click to edit S/R Vhatkar 4.0 settings" onClick={() => setVhatkarSettingsOpen(true)}>
              <span className="lg-chip-name">S/R Vhatkar 4.0</span>
              <span className="lg-chip-sets">{settings.targetLines}, {settings.proximityATRMultiple}</span>
            </button>
            {props.indicatorsHidden && <EyeOff size={13} />}
            <span className="lg-chip-controls">
              <button aria-label="Configure S/R Vhatkar 4.0" title="Indicator inputs" disabled={props.indicatorsLocked} onClick={() => setVhatkarSettingsOpen(true)}><Settings size={13} /></button>
              <button className="lg-chip-remove" aria-label="Remove VHATKAR indicator" title="Remove S/R Vhatkar 4.0" disabled={props.indicatorsLocked} onClick={() => toggleIndicator('VHATKAR')}><X size={13} /></button>
            </span>
          </div>
        )}

      </div>
      {totalIndicatorCount > 0 && (
        <button
          type="button"
          className="lg-fold-btn"
          data-testid="fold-indicators-btn"
          aria-label={indicatorsFolded ? 'Expand all indicators' : 'Fold all indicators'}
          aria-pressed={indicatorsFolded}
          title={indicatorsFolded ? `${totalIndicatorCount} indicator${totalIndicatorCount === 1 ? '' : 's'} hidden — click to unfold` : 'Fold all indicator chips'}
          onClick={() => props.onPatch(config.id, { indicatorsFolded: !indicatorsFolded })}
        >
          <span className="lg-fold-icon">
            <svg className="lg-fold-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={indicatorsFolded ? 'M6 9 L12 15 L18 9' : 'M6 15 L12 9 L18 15'} />
            </svg>
          </span>
          {indicatorsFolded && <span className="lg-fold-count">{totalIndicatorCount}</span>}
        </button>
      )}
      </div>

      {referenceGold && !compact && !props.indicatorsHidden && <div className="reference-script-legends" title="Inactive screenshot reference label; this other custom script is not computed."><span>Consecutive Candle Levels — Lines Only 1 2 <EyeOff size={15} /></span></div>}
    </div>

    {market.error && <div className="feed-error" role="alert"><span>{market.error}. {market.data ? 'Showing stale data.' : 'No prices loaded.'}</span><button onClick={market.refresh}>Retry</button></div>}

    <div className="chart-stage">
      <TradingChart
        ref={chart}
        onDataReady={recordChartReady}
        strategyResults={strategyResults}
        candleCloseAt={item.market?.assetClass === 'equity' && market.data?.marketState?.open ? config.interval === '1440' ? Date.parse(market.data.marketState.nextClose) / 1000 : Math.min(intervalEnd(candles.at(-1)?.time ?? 0, config.interval), Date.parse(market.data.marketState.nextClose) / 1000) : undefined}
        candleCountdown={!expired && (item.market?.assetClass !== 'equity' || market.data?.marketState?.open === true && !config.interval.endsWith('M') && Number(config.interval) <= 1440) && props.mode === 'live' && props.replayIndex === null && !priceBased && (!profileType || config.chartType === 'volume-footprint')}
        lockedCursorTime={props.lockedCursorTime}
        onContextMenu={point => props.onContextMenu?.({ ...point, price: point.price === null ? null : Number(formatInstrumentPrice(config.symbol, point.price).replaceAll(',', '')), chartId: config.id, symbol: config.symbol, interval: config.interval, candles: sourceCandles, lastPrice: quote?.price ?? candles.at(-1)?.close ?? null })}
        onNeedHistory={props.mode === 'live' && props.replayIndex === null && !props.historyPaused ? () => market.loadOlder(undefined, true) : undefined}
        candles={candles}
        chartStyleSettings={chartStyle}
        profileData={profileDisplay.bars}
        trades={config.chartType === 'ticks' ? tape.trades : undefined}
        emptyMessage={option && !sourceCandles.length ? 'No traded candles available from Delta for this contract.' : priceBased && sourceCandles.length ? priceDisplay.error ?? 'No completed price bars. Reduce the box size in chart style settings.' : undefined}
        symbol={config.symbol}
        interval={config.interval}
        chartType={config.chartType}
        indicators={config.indicators}
        indicatorSettings={config.indicatorSettings}
        indicatorStyles={{ ...config.indicatorStyles, ...Object.fromEntries(config.customIndicators?.map(instance => [instance.id, instance.style]).filter(([, style]) => style) as [string, PlotStyleOverride][] ?? []) }}
        customPlots={customPlots}
        paneHeights={config.paneHeights}
        activePaneOwnerKeys={activePaneOwnerKeys}
        onPaneHeightsChange={handlePaneHeightsChange}
        onSubpaneHostsChange={handleSubpaneHostsChange}
        dataWindowActive={dataWindow.active}
        dataWindowSticky={dataWindow.sticky}
        onDataWindowChange={handleDataWindowChange}
        onDataWindowMove={handleDataWindowMove}
        replaySelecting={props.replaySelecting}
        onReplaySelect={props.onReplaySelect}
        vhatkarResult={vhatkar}
        vhatkarSideways={settings.showSidewaysRange}
        vhatkarTradeZones={settings.targetDisplay !== 'last-three'}
        showVolume={config.showVolume}
        volumeOverlay={config.volumeOverlay}
        timezone={config.timezone}
        referenceGold={referenceGold}
        referenceTetherGold={referenceTetherGold && !compact}
        showGrid={config.showGrid}
        reservedTopSpace={headerHeight}
        drawings={props.drawings}
        tool={active ? props.tool : 'cursor'}
        selected={active ? props.selected : null}
        magnet={props.drawingSettings.drawingMagnet}
        magnetMode={props.magnetMode}
        drawingDefaults={props.drawingDefaults}
        onEditDrawing={props.onEditDrawing}
        onError={props.onDrawingError}
        cursorMode={props.cursorMode}
        theme={props.theme}
        snapToIndicators={props.snapToIndicators}
        indicatorsHidden={props.indicatorsHidden}
        valuesOnLongPress={props.valuesOnLongPress}
        paperAccount={props.replayIndex === null ? props.mode === 'demo' ? props.drawingSettings.paper : props.drawingSettings.paperLive : undefined}
        positionsHidden={props.positionsHidden}
        drawingSync={props.drawingSync}
        chartId={config.id}
        layoutId={props.layoutId}
        drawingsLocked={props.drawingSettings.drawingsLocked}
        drawingsHidden={props.drawingSettings.drawingsHidden}
        onSelect={props.onSelect}
        onDrawings={props.onDrawings}
        onComplete={props.onComplete}
        onCrosshair={setHover}
        onCrosshairTime={publishCrosshair}
      />
      <DataWindowOverlay
        ref={dataWindowRef}
        active={dataWindow.active}
        initialPoint={dataWindow.point}
        symbol={config.symbol}
        interval={config.interval}
        chartType={config.chartType}
        timezone={config.timezone}
        bar={legend ?? null}
        candles={candles}
        showVolume={config.showVolume}
        indicators={config.indicators}
        indicatorSettings={config.indicatorSettings}
        indicatorStyles={config.indicatorStyles}
        customIndicators={customIndicatorsList}
        customScript={customScript}
        vhatkar={vhatkar}
        vhatkarSettings={settings}
        indicatorsHidden={props.indicatorsHidden}
      />
      {props.overlay}
    </div>

    {vhatkarSettingsOpen && <VhatkarSettings value={config.vhatkar} symbol={config.symbol} onClose={() => setVhatkarSettingsOpen(false)} onSave={value => { if (!props.indicatorsLocked) props.onPatch(config.id, { vhatkar: value }); }} />}
    {customScriptEditing && customScriptEditingResult && <CustomScriptInputsDialog key={customScriptEditing.id} instance={customScriptEditing} inputs={customScriptEditingResult.inputs} onClose={() => setCustomScriptSettingsOpen(null)} onSave={inputs => props.onPatch(config.id, { customIndicators: config.customIndicators!.map(instance => instance.id === customScriptEditing.id ? { ...instance, inputs } : instance) })} />}
    {styleSettingsOpen && <ChartStyleSettingsDialog type={config.chartType} value={config.chartStyleSettings} onClose={() => setStyleSettingsOpen(false)} onSave={chartStyleSettings => props.onPatch(config.id, { chartStyleSettings })} />}
    {technicalStyleOpen && <TechnicalIndicatorStyleDialog key={technicalStyleOpen + '-style'} indicator={technicalStyleOpen} value={config.indicatorSettings} style={config.indicatorStyles} locked={props.indicatorsLocked} onClose={() => setTechnicalStyleOpen(null)} onSave={({ inputs, style }) => { if (!props.indicatorsLocked) props.onPatch(config.id, { indicatorSettings: inputs, indicatorStyles: { ...config.indicatorStyles, ...style } }); }} />}
    {customStyleOpen && <CustomStyleDialogWrapper key={customStyleOpen} config={config} instanceId={customStyleOpen} onClose={() => setCustomStyleOpen(null)} onPatch={props.onPatch} customScript={customScript} />}
  </section>;
}

function CustomStyleDialogWrapper({ config, instanceId, onClose, onPatch, customScript }: {
  config: ChartSlot; instanceId: string; onClose: () => void;
  onPatch: (id: string, value: Partial<Omit<ChartSlot, 'id'>>) => void;
  customScript: CustomScriptState[];
}) {
  const instance = config.customIndicators?.find(value => value.id === instanceId);
  if (!instance) return null;
  const state = customScript.find(value => value.id === instanceId);
  return <IndicatorStyleDialog instance={instance} result={state?.result ?? null} onClose={onClose} onSave={({ inputs, style, color }) => onPatch(config.id, { customIndicators: config.customIndicators!.map(value => value.id === instanceId ? { ...value, inputs: inputs ?? value.inputs, style, color } : value) })} />;
}
