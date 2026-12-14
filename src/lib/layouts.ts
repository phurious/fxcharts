import { OANDA_PAIRS } from './forex-pairs';
import { INSTRUMENTS } from './instruments';
import type { ChartLayout, ChartSlot, Workspace } from './types';
import { DEFAULT_VHATKAR } from './vhatkar';
import { updateWatchlistWorkspace } from './watchlists';

export const chartCount = (arrangement: ChartLayout['arrangement']) => ({ single: 1, 'two-columns': 2, 'four-grid': 4 })[arrangement];
export function chartFields(source: Pick<Workspace, 'symbol' | 'interval' | 'chartType' | 'chartStyleSettings' | 'indicators' | 'indicatorSettings' | 'indicatorStyles' | 'vhatkar' | 'showGrid' | 'showVolume' | 'volumeOverlay' | 'timezone' | 'customIndicators' | 'customStrategies' | 'paneHeights' | 'indicatorsFolded'>) {
  return {
    symbol: source.symbol,
    interval: source.interval,
    chartType: source.chartType,
    ...(source.chartStyleSettings ? { chartStyleSettings: { ...source.chartStyleSettings } } : {}),
    indicators: [...source.indicators],
    ...(source.customIndicators ? { customIndicators: structuredClone(source.customIndicators) } : {}),
    ...(source.customStrategies ? { customStrategies: structuredClone(source.customStrategies) } : {}),
    ...(source.indicatorSettings ? { indicatorSettings: structuredClone(source.indicatorSettings) } : {}),
    ...(source.indicatorStyles ? { indicatorStyles: structuredClone(source.indicatorStyles) } : {}),
    ...(source.vhatkar ? { vhatkar: { ...source.vhatkar } } : {}),
    showVolume: source.showVolume,
    showGrid: source.showGrid,
    ...(source.volumeOverlay !== undefined ? { volumeOverlay: source.volumeOverlay } : {}),
    ...(source.timezone !== undefined ? { timezone: source.timezone } : {}),
    ...(source.paneHeights ? { paneHeights: { ...source.paneHeights } } : {}),
    ...(source.indicatorsFolded !== undefined ? { indicatorsFolded: source.indicatorsFolded } : {}),
  };
}
export function layoutFromWorkspace(workspace: Workspace): ChartLayout {
  return workspace.multiChart ?? { version: 1, arrangement: 'single', activeChartId: 'chart-1', syncTimeframe: true, syncCrosshair: true, charts: [{ id: 'chart-1', ...chartFields(workspace) }] };
}
export const visibleCharts = (layout: ChartLayout) => layout.charts.slice(0, chartCount(layout.arrangement));
export const activeChart = (layout: ChartLayout) => visibleCharts(layout).find(chart => chart.id === layout.activeChartId)!;
export function withLayout(workspace: Workspace, config: ChartLayout): Workspace {
  const selected = activeChart(config);
  return { ...workspace, ...chartFields(selected), chartStyleSettings: selected.chartStyleSettings ? { ...selected.chartStyleSettings } : undefined, customIndicators: structuredClone(selected.customIndicators ?? []), customStrategies: structuredClone(selected.customStrategies ?? []), indicatorSettings: selected.indicatorSettings ? structuredClone(selected.indicatorSettings) : undefined, indicatorStyles: selected.indicatorStyles ? structuredClone(selected.indicatorStyles) : undefined, paneHeights: selected.paneHeights ? { ...selected.paneHeights } : undefined, indicatorsFolded: selected.indicatorsFolded, vhatkar: { ...(selected.vhatkar ?? DEFAULT_VHATKAR) }, multiChart: config };
}
export function arrangeCharts(workspace: Workspace, arrangement: ChartLayout['arrangement']): Workspace {
  const old = layoutFromWorkspace(workspace), selected = activeChart(old);
  const charts = [...old.charts];
  const baseSymbol = charts[0].symbol;
  const alternatives = baseSymbol.startsWith('oanda:')
    ? Object.keys(OANDA_PAIRS).map(pair => `oanda:${pair}`).filter(symbol => symbol !== baseSymbol)
    : baseSymbol.startsWith('backtest:')
      ? [baseSymbol]
      : INSTRUMENTS.filter(i => i.deltaSymbol && i.symbol !== baseSymbol).map(i => i.symbol);
  while (charts.length < chartCount(arrangement)) charts.push({ ...chartFields(selected), id: `chart-${charts.length + 1}`, symbol: alternatives[(charts.length - 1) % alternatives.length] });
  const activeChartId = charts.slice(0, chartCount(arrangement)).some(c => c.id === old.activeChartId) ? old.activeChartId : charts[0].id;
  return withLayout(workspace, { ...old, arrangement, charts, activeChartId });
}
export function updateChart(workspace: Workspace, id: string, changes: Partial<Omit<ChartSlot, 'id'>>): Workspace {
  const config = layoutFromWorkspace(workspace);
  if (!visibleCharts(config).some(c => c.id === id)) return workspace;
  return withLayout(workspace, { ...config, activeChartId: id, charts: config.charts.map(c => ({ ...c, ...(c.id === id ? changes : {}), ...(changes.interval && config.syncTimeframe ? { interval: changes.interval } : {}) })) });
}
export function updateWorkspace(workspace: Workspace, changes: Partial<Workspace>): Workspace {
  const merged = updateWatchlistWorkspace(workspace,changes);
  if (changes.multiChart) return withLayout(merged, changes.multiChart);
  if (!workspace.multiChart) return merged;
  const fields: Partial<Omit<ChartSlot, 'id'>> = {};
  for (const key of ['symbol', 'interval', 'chartType', 'chartStyleSettings', 'indicators', 'customIndicators', 'customStrategies', 'indicatorSettings', 'indicatorStyles', 'vhatkar', 'showGrid', 'showVolume', 'volumeOverlay', 'timezone', 'paneHeights', 'indicatorsFolded'] as const) {
    if (changes[key] !== undefined) Object.assign(fields, { [key]: changes[key] });
  }
  return updateChart(merged, workspace.multiChart.activeChartId, fields);
}
export function linkTimeframes(workspace: Workspace, enabled: boolean): Workspace {
  const config = layoutFromWorkspace(workspace), interval = activeChart(config).interval;
  return withLayout(workspace, { ...config, syncTimeframe: enabled, charts: config.charts.map(c => enabled ? { ...c, interval } : c) });
}
