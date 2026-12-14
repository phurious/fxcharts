import { INSTRUMENTS, instrument, isSupportedSymbol, INDICATOR_INFO } from './instruments';
import { isInterval } from './timeframes';
import { SUPPORTED_CHART_TYPES } from './chart-styles';
import type { AlertCondition, AlertMetric, ChartLayout, FeedMode, Workspace } from './types';
import { activeChart, chartCount, chartFields } from './layouts';
import { DRAWING_SPECS, parseDrawings, parseDrawingStyle } from './drawings';
import { DEFAULT_VHATKAR, parseVhatkarSettings } from './vhatkar';
import { parseIndicatorSettings } from './indicator-settings';
import { parseIndicatorStyle } from './indicator-style';
import { parseChartStyleSettings } from './price-charts';
import { parseCustomScriptDocuments, parseCustomScriptInstances, parseCustomStrategies } from './customScript';
import { parseWatchlists } from './watchlists';

export function parsePaneHeights(input: unknown): Record<string, number> | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const entries = Object.entries(input as Record<string, unknown>);
  if (!entries.length || entries.length > 64) return undefined;
  const out: Record<string, number> = {};
  for (const [key, raw] of entries) {
    if (!key || key.length > 120) continue;
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (Number.isFinite(n) && n >= 20 && n <= 4000) out[key] = Math.round(n);
  }
  return Object.keys(out).length ? out : undefined;
}

export function parseChartLayout(input: unknown): ChartLayout {
  if (!input || typeof input !== 'object') throw new Error('Invalid chart layout');
  const value = input as ChartLayout;
  if (value.version !== 1 || !['single', 'two-columns', 'four-grid'].includes(value.arrangement) || typeof value.syncTimeframe !== 'boolean' || typeof value.syncCrosshair !== 'boolean') throw new Error('Invalid layout settings');
  if (!Array.isArray(value.charts) || value.charts.length < chartCount(value.arrangement) || value.charts.length > 4) throw new Error('Layout must contain 1–4 chart configurations');
  const ids = new Set<string>();
  const charts = value.charts.map(c => {
    if (!c || typeof c.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(c.id) || ids.has(c.id)) throw new Error('Chart IDs must be valid and unique');
    ids.add(c.id);
    if (!isSupportedSymbol(c.symbol) || !isInterval(c.interval) || !SUPPORTED_CHART_TYPES.includes(c.chartType) || typeof c.showVolume !== 'boolean' || typeof c.showGrid !== 'boolean') throw new Error('Invalid chart configuration');
    if (!Array.isArray(c.indicators) || c.indicators.length > Object.keys(INDICATOR_INFO).length || new Set(c.indicators).size !== vIndicatorsLen(c.indicators) || c.indicators.some(i => !Object.hasOwn(INDICATOR_INFO, i))) throw new Error('Invalid chart indicators');
    if (c.volumeOverlay !== undefined && typeof c.volumeOverlay !== 'boolean') throw new Error('Invalid volume placement');
    if (c.indicatorsFolded !== undefined && typeof c.indicatorsFolded !== 'boolean') throw new Error('Invalid fold state');
    if (c.timezone !== undefined && !['UTC', 'Asia/Kolkata'].includes(c.timezone)) throw new Error('Invalid chart timezone');
    const indicatorStyles = c.indicatorStyles !== undefined ? parseIndicatorStyle(c.indicatorStyles) : undefined;
    const paneHeights = c.paneHeights !== undefined ? parsePaneHeights(c.paneHeights) : undefined;
    return {
      id: c.id,
      ...chartFields(c),
      ...(c.chartStyleSettings !== undefined ? { chartStyleSettings: parseChartStyleSettings(c.chartStyleSettings) } : {}),
      ...(c.customIndicators !== undefined ? { customIndicators: parseCustomScriptInstances(c.customIndicators) } : {}),
      ...(c.customStrategies !== undefined ? { customStrategies: parseCustomStrategies(c.customStrategies) } : {}),
      ...(c.indicatorSettings !== undefined ? { indicatorSettings: parseIndicatorSettings(c.indicatorSettings) } : {}),
      ...(indicatorStyles ? { indicatorStyles } : {}),
      ...(paneHeights ? { paneHeights } : {}),
      ...(c.vhatkar !== undefined ? { vhatkar: parseVhatkarSettings(c.vhatkar) } : {}),
    };
  });
  if (!charts.slice(0, chartCount(value.arrangement)).some(c => c.id === value.activeChartId)) throw new Error('Active chart must be visible');
  if (value.syncTimeframe && charts.some(c => c.interval !== charts[0].interval)) throw new Error('Linked timeframes must match');
  return { version: 1, arrangement: value.arrangement, activeChartId: value.activeChartId, syncTimeframe: value.syncTimeframe, syncCrosshair: value.syncCrosshair, charts };
}
function vIndicatorsLen(list: unknown[]): number { return list.length; }

export function parseSavedLayout(input: unknown) {
  if (!input || typeof input !== 'object') throw new Error('Invalid saved layout');
  const value = input as { name?: unknown; config?: unknown; workspace?: unknown };
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 60 || /\p{Cc}/u.test(value.name)) throw new Error('Layout name must be 1–60 characters without control characters');
  return { name: value.name.trim(), config: parseChartLayout(value.config), ...(value.workspace !== undefined ? { workspace: parseWorkspace(value.workspace) } : {}) };
}
export function parseAlert(input: unknown): { symbol: string; metric: AlertMetric; target: number; condition: AlertCondition; mode: FeedMode } {
  if (!input || typeof input !== 'object') throw new Error('Invalid alert');
  const v = input as Record<string, unknown>;
  if (typeof v.symbol !== 'string' || !isSupportedSymbol(v.symbol)) throw new Error('Unsupported symbol');
  const metric = v.metric ?? 'price';
  if (!['price', 'spread', 'premium', 'volume_spike', 'funding_rate', 'open_interest_change', 'new_high', 'new_low', 'exchange_outage'].includes(String(metric))) throw new Error('Invalid alert metric');
  if (typeof v.target !== 'number' || !Number.isFinite(v.target) || (metric !== 'new_high' && metric !== 'new_low' && v.target <= 0)) throw new Error('Target must be a valid positive threshold');
  if (!['above', 'below', 'cross_up', 'cross_down'].includes(String(v.condition)) || ((metric === 'new_high' || metric === 'new_low' || metric === 'exchange_outage') && v.condition !== 'above')) throw new Error('Invalid alert condition');
  if (v.mode !== 'demo' && v.mode !== 'live') throw new Error('Invalid data mode');
  return { symbol: v.symbol, metric: metric as AlertMetric, target: v.target, condition: v.condition as AlertCondition, mode: v.mode };
}
export function parseWorkspace(input: unknown): Workspace {
  if (!input || typeof input !== 'object') throw new Error('Invalid workspace');
  const v = input as Workspace;
  if (!isSupportedSymbol(v.symbol) || !isInterval(v.interval)) throw new Error('Unsupported symbol or timeframe');
  if (!['demo', 'live'].includes(v.mode) || !SUPPORTED_CHART_TYPES.includes(v.chartType)) throw new Error('Invalid chart settings');
  if (!Array.isArray(v.indicators) || v.indicators.length > Object.keys(INDICATOR_INFO).length || new Set(v.indicators).size !== v.indicators.length || v.indicators.some(i => !Object.hasOwn(INDICATOR_INFO, i))) throw new Error('Invalid indicators');
  if (!Array.isArray(v.watchlist) || v.watchlist.length > 32 || new Set(v.watchlist).size !== v.watchlist.length || v.watchlist.some(s => !isSupportedSymbol(s))) throw new Error('Invalid watchlist');
  const watchlists=v.watchlists!==undefined?parseWatchlists(v.watchlists):undefined;
  if(v.activeWatchlistId!==undefined&&!watchlists)throw new Error('Watchlist selection requires saved watchlists.');
  const activeWatchlistId=watchlists?(v.activeWatchlistId??watchlists[0].id):undefined;
  if(watchlists&&(typeof activeWatchlistId!=='string'||!watchlists.some(list=>list.id===activeWatchlistId)))throw new Error('The active watchlist must exist.');
  const watchlist=watchlists?watchlists.find(list=>list.id===activeWatchlistId)!.symbols:[...v.watchlist];
  if (typeof v.showVolume !== 'boolean' || typeof v.showGrid !== 'boolean' || typeof v.notes !== 'string' || v.notes.length > 20000) throw new Error('Invalid workspace settings');
  const drawings = parseDrawings(v.drawings);
  const drawingSettings: Partial<Workspace> = {};
  if (v.customScripts !== undefined) drawingSettings.customScripts = parseCustomScriptDocuments(v.customScripts);
  if (v.customIndicators !== undefined) drawingSettings.customIndicators = parseCustomScriptInstances(v.customIndicators);
  if (v.customStrategies !== undefined) drawingSettings.customStrategies = parseCustomStrategies(v.customStrategies);
  if (v.indicatorSettings !== undefined) drawingSettings.indicatorSettings = parseIndicatorSettings(v.indicatorSettings);
  if (v.indicatorStyles !== undefined) { const indicatorStyles = parseIndicatorStyle(v.indicatorStyles); if (indicatorStyles) drawingSettings.indicatorStyles = indicatorStyles; }
  if (v.paneHeights !== undefined) { const paneHeights = parsePaneHeights(v.paneHeights); if (paneHeights) drawingSettings.paneHeights = paneHeights; }
  if (v.theme !== undefined) { if (!['light', 'dark'].includes(v.theme)) throw new Error('Invalid theme'); drawingSettings.theme = v.theme; }
  if (v.chartStyleSettings !== undefined) drawingSettings.chartStyleSettings = parseChartStyleSettings(v.chartStyleSettings);
  if (v.vhatkar !== undefined) drawingSettings.vhatkar = parseVhatkarSettings(v.vhatkar);
  for (const key of ['drawingMagnet', 'drawingsLocked', 'drawingsHidden', 'stayInDrawingMode', 'volumeOverlay', 'referenceStyle', 'snapToIndicators', 'indicatorsHidden', 'positionsHidden', 'indicatorsLocked', 'removeLockedDrawings', 'valuesOnLongPress', 'indicatorsFolded'] as const) if (v[key] !== undefined) {
    if (typeof v[key] !== 'boolean') throw new Error('Invalid drawing settings');
    drawingSettings[key] = v[key];
  }
  if (v.timezone !== undefined && !['UTC', 'Asia/Kolkata'].includes(v.timezone)) throw new Error('Invalid chart timezone');
  if (v.timezone !== undefined) drawingSettings.timezone = v.timezone;
  if (v.drawingDefaults !== undefined) drawingSettings.drawingDefaults = parseDrawingStyle(v.drawingDefaults);
  if (v.drawingMagnetMode !== undefined) { if (!['off', 'weak', 'strong'].includes(v.drawingMagnetMode)) throw new Error('Invalid magnet mode'); drawingSettings.drawingMagnetMode = v.drawingMagnetMode; }
  if (v.cursorMode !== undefined) { if (!['cross', 'dot', 'arrow', 'demonstration', 'magic', 'eraser'].includes(v.cursorMode)) throw new Error('Invalid cursor'); drawingSettings.cursorMode = v.cursorMode; }
  if (v.drawingSync !== undefined) { if (!['symbol', 'chart'].includes(v.drawingSync)) throw new Error('Invalid drawing sync'); drawingSettings.drawingSync = v.drawingSync; }
  if (v.favoriteDrawingTools !== undefined) { if (!Array.isArray(v.favoriteDrawingTools) || v.favoriteDrawingTools.length > 24 || new Set(v.favoriteDrawingTools).size !== v.favoriteDrawingTools.length || v.favoriteDrawingTools.some(id => !Object.hasOwn(DRAWING_SPECS, id))) throw new Error('Invalid favorite tools'); drawingSettings.favoriteDrawingTools = [...v.favoriteDrawingTools]; }
  for (const paper of [v.paper, ...(v.paperLive !== undefined ? [v.paperLive] : [])]) {
    if (!paper || !Number.isFinite(paper.cash) || paper.cash < 0 || typeof paper.holdings !== 'object' || !paper.holdings || !Array.isArray(paper.orders) || paper.orders.length > 200) throw new Error('Invalid paper account');
    if (paper.currency !== undefined && !['USD', 'USDT', 'USDC'].includes(paper.currency)) throw new Error('Invalid paper account currency');
    if (paper.currency !== undefined) for (const symbol of [...Object.keys(paper.holdings), ...paper.orders.map(order => order.symbol)]) {
      if (isSupportedSymbol(symbol) && (instrument(symbol).quoteCurrency ?? 'USD') !== paper.currency) throw new Error('Paper positions must use the account currency');
    }
    for (const [s, h] of Object.entries(paper.holdings)) {
      if (!isSupportedSymbol(s) || !h || !Number.isFinite(h.quantity) || h.quantity <= 0 || !Number.isFinite(h.average) || h.average <= 0) throw new Error('Invalid position');
    }
    for (const o of paper.orders) {
      if (!o || typeof o.id !== 'string' || !isSupportedSymbol(o.symbol) || !['buy', 'sell'].includes(o.side) || !Number.isFinite(o.quantity) || !Number.isFinite(o.price) || o.quantity <= 0 || o.price <= 0 || !Number.isFinite(o.time) || !['demo', 'live'].includes(o.mode)) throw new Error('Invalid order');
    }
  }
  const multiChart = v.multiChart !== undefined ? parseChartLayout(v.multiChart) : undefined;
  if (multiChart) {
    if (activeChart(multiChart).chartStyleSettings !== undefined) drawingSettings.chartStyleSettings = parseChartStyleSettings(activeChart(multiChart).chartStyleSettings);
    else delete drawingSettings.chartStyleSettings;
    drawingSettings.customIndicators = parseCustomScriptInstances(activeChart(multiChart).customIndicators ?? []);
    drawingSettings.customStrategies = parseCustomStrategies(activeChart(multiChart).customStrategies ?? []);
    drawingSettings.vhatkar = { ...(activeChart(multiChart).vhatkar ?? DEFAULT_VHATKAR) };
    if (activeChart(multiChart).indicatorSettings !== undefined) drawingSettings.indicatorSettings = structuredClone(activeChart(multiChart).indicatorSettings);
    else delete drawingSettings.indicatorSettings;
    if (activeChart(multiChart).paneHeights !== undefined) drawingSettings.paneHeights = { ...activeChart(multiChart).paneHeights };
    else delete drawingSettings.paneHeights;
    if (activeChart(multiChart).indicatorsFolded !== undefined) drawingSettings.indicatorsFolded = activeChart(multiChart).indicatorsFolded;
    else delete drawingSettings.indicatorsFolded;
  }
  if (v.selectedLayoutId !== undefined && v.selectedLayoutId !== null && (typeof v.selectedLayoutId !== 'string' || !v.selectedLayoutId || v.selectedLayoutId.length > 100)) throw new Error('Invalid selected layout');
  return { symbol: v.symbol, interval: v.interval, mode: v.mode, chartType: v.chartType, indicators: v.indicators, watchlist, ...(watchlists?{watchlists,activeWatchlistId}:{}), drawings, showVolume: v.showVolume, showGrid: v.showGrid, notes: v.notes, paper: v.paper, ...(v.paperLive !== undefined ? { paperLive: v.paperLive } : {}), ...(multiChart ? { ...chartFields(activeChart(multiChart)), multiChart } : {}), ...(v.selectedLayoutId !== undefined ? { selectedLayoutId: v.selectedLayoutId } : {}), ...drawingSettings };
}
