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
  return { ...layout, charts: layout.charts.map(chart => ({ ...chart, symbol: chartSymbol(chart.symbol, wasSample) })) };
}
export function liveWorkspace(workspace: Workspace): Workspace {
  const symbol = chartSymbol(workspace.symbol, workspace.mode === 'demo');
  const watchlist = [...new Set(workspace.watchlist.filter(live))];
  if (workspace.mode === 'demo' && !watchlist.includes(symbol) && watchlist.length < 32) watchlist.unshift(symbol);
  const named=workspace.watchlists?parseWatchlists(workspace.watchlists).map(list=>({...list,symbols:list.symbols.filter(live)})):undefined;
  const active=named?watchlistState({...workspace,watchlists:named}).active:undefined;
  const normalized: Workspace = { ...workspace, mode: 'live', symbol, ...(named?{watchlists:named,activeWatchlistId:active!.id}:{}), watchlist:active?[...active.symbols]:watchlist.length||workspace.watchlist.length===0?watchlist:[...DEFAULT_WORKSPACE.watchlist] };
  return workspace.multiChart ? withLayout(normalized, liveLayout(workspace.multiChart, workspace.mode === 'demo')) : normalized;
}
