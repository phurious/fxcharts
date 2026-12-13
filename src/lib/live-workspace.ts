import { DEFAULT_LIVE_SYMBOL, DEFAULT_WORKSPACE, instrument, isSupportedSymbol, supportsLiveData } from './instruments';
import { withLayout } from './layouts';
import type { ChartLayout, Workspace } from './types';
import { parseWatchlists, watchlistState } from './watchlists';
const live = (symbol: string) => isSupportedSymbol(symbol) && supportsLiveData(symbol);
function chartSymbol(symbol: string, wasSample: boolean) {
  if (!live(symbol)) return DEFAULT_LIVE_SYMBOL;
  if (wasSample && !instrument(symbol).deltaSymbol && !instrument(symbol).market) return DEFAULT_LIVE_SYMBOL;
  return symbol;
}
export function liveLayout(layout: ChartLayout, wasSample = false): ChartLayout {
  return { ...layout, charts: layout.charts.map(chart => ({ ...chart, symbol: chartSymbol(chart.symbol, wasSample), chartType: liveChartType(chart.symbol, chart.chartType) })) };
}
// Tick tape draws from the offline tick archive; adapters without recorded
// ticks render candles instead of a dead chart type.
function liveChartType(symbol: string, chartType: Workspace["chartType"]): Workspace["chartType"] {
  return chartType === 'ticks' && !symbol.startsWith('backtest:') ? 'candles' : chartType;
}
export function liveWorkspace(workspace: Workspace): Workspace {
  const symbol = chartSymbol(workspace.symbol, workspace.mode === 'demo');
  const watchlist = [...new Set(workspace.watchlist.filter(live))];
  if (workspace.mode === 'demo' && !watchlist.includes(symbol) && watchlist.length < 32) watchlist.unshift(symbol);
  const named=workspace.watchlists?parseWatchlists(workspace.watchlists).map(list=>({...list,symbols:list.symbols.filter(live)})):undefined;
  const active=named?watchlistState({...workspace,watchlists:named}).active:undefined;
  const normalized: Workspace = { ...workspace, mode: 'live', symbol, chartType: liveChartType(symbol, workspace.chartType), ...(named?{watchlists:named,activeWatchlistId:active!.id}:{}), watchlist:active?[...active.symbols]:watchlist.length||workspace.watchlist.length===0?watchlist:[...DEFAULT_WORKSPACE.watchlist] };
  return workspace.multiChart ? withLayout(normalized, liveLayout(workspace.multiChart, workspace.mode === 'demo')) : normalized;
}
