'use client';
import { ChartSiteInfo } from './chart-site-info';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFeatureEventTracker, recordFeatureEvent } from '@/lib/feature-analytics';
import {
  intervalMinutes,
  intervalEnd,
  intervalChoices,
  intervalLabel as formatIntervalLabel,
  isInterval,
  isSecondsInterval,
  sourceInterval,
  timeframeCode,
} from "@/lib/timeframes";
import { PROVIDERS } from "@/lib/markets";
import { randomId } from "@/lib/uuid";
import type { Interval } from "@/lib/types";
import { CHART_TYPE_CHOICES } from "@/lib/chart-styles";
import { ChartStyleIcon } from "./chart-style-icons";
import { CustomIntervalDialog } from "./chart-controls";
import { ChangeIntervalDialog } from './change-interval-dialog';
import { ChartContextMenu, type ChartContextAction } from './chart-context-menu';
import { ChartDataDialog } from './chart-data-dialog';
import { ChartTemplateDialog } from './chart-template-dialog';
import { chartTemplateSettings, contextualOrderType, copyDrawingPayload, parseChartTemplates, pastedDrawings, type ChartContext, type ChartOrderDraft, type ChartTemplate } from '@/lib/chart-context';
import {
  Activity,
  Bell,
  CandlestickChart,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  CircleHelp,
  Crosshair,
  Download,
  Expand,
  Eye,
  Grip,
  LayoutGrid,
  List,
  LoaderCircle,
  Maximize,
  Minus,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  Redo2,
  Search,
  Settings,
  ShieldCheck,
  SkipForward,
  StickyNote,
  Trash2,
  TrendingUp,
  Undo2,
  Wallet,
  X,
  RectangleHorizontal,
  Wifi,
  WifiOff,
  UserRound,
  Save,
  Menu,
  CirclePlus,
  Square,
  Bookmark,
  AlarmClock,
  Layers3,
  Sparkles,
  Target,
  Layers2,
  CalendarDays,
  Rss,
  MessageSquare,
  Grid3X3,
  Hexagon,
  Zap,
  Lightbulb,
  Copy,
  Code,
  ShoppingCart,
  Link2,
} from "lucide-react";
import {
  ALL_SYMBOLS,
  DEFAULT_WORKSPACE,
  INDICATOR_INFO,
  INTERVALS,
  compact,
  formatPrice,
  formatInstrumentPrice,
  instrument,
  supportsLiveData,
  isSupportedSymbol,
} from "@/lib/instruments";
import { liveLayout, liveWorkspace } from "@/lib/live-workspace";
import { RequestError, requestJson, useAlerts, useMarket, useWatchlistQuotes, usePrefetchMarketHistory } from "@/lib/hooks";
import { applySavedLayoutToWorkspace, extractLayoutSnapshot, readLocalSavedLayouts, upsertLocalSavedLayout, writeLocalSavedLayouts } from "@/lib/layout-storage";
import { createWatchlist, deleteWatchlist, renameWatchlist, selectWatchlist, watchlistState } from "@/lib/watchlists";
import { WatchlistSwitcher } from "./watchlist-switcher";
import { useWorkspace, workspaceCacheKey } from "@/lib/store";
import { mergeRestoreEdits, restoreWorkspace } from "@/lib/workspace-restore";
import { cacheGuestWorkspacePreferences, readGuestWorkspacePreferences } from '@/lib/guest-workspace-cache';
import { clientAccountKey } from '@/lib/client-request';
import { cacheDrawings, cachedDrawings, drawingCacheKey, readDrawingCache, recoverDrawingCache } from '@/lib/drawing-cache';
import { parseWorkspace } from "@/lib/validation";
import type {
  Candle,
  DrawingType,
  Indicator,
  Tool,
  Workspace,
  User,
  SavedChartLayout,
} from "@/lib/types";
import type { ChartHandle } from "./chart";
import { ChartPane } from "./chart-pane";
import { LayoutDialog } from "./layout-dialog";
import { activeChart, layoutFromWorkspace, visibleCharts } from "@/lib/layouts";
import { CrosshairSync } from "@/lib/chart-sync";
import { Modal } from "./modal";
import { DrawingToolbar } from "./drawing-toolbar";
import { DrawingManager, DrawingSettings } from "./drawing-dialogs";
import { DRAWING_SPECS, parseDrawings, toolHint } from "@/lib/drawings";
import {
  DRAWING_TOOL_ICONS,
  ChartBarsIcon,
  IndicatorsIcon,
  AlertCreateIcon,
  ReplayIcon,
  QuickSettingsIcon,
  SettingsHexIcon,
  FullscreenIcon,
  IdeaIcon,
  WatchlistIcon,
  LayersIcon,
  StarPanelIcon,
  TargetPanelIcon,
  MountainPanelIcon,
  MountainClockIcon,
  CalendarPanelIcon,
  AppsPanelIcon,
} from "./trading-icons";
import { referenceTimeForSymbol } from "@/lib/reference-market";
import { IconButton } from "./ui";
import {
  AccountDialog,
  AlertDialog,
  HelpDialog,
  IndicatorDialog,
  SettingsDialog,
  SymbolDialog,
} from "./dialogs";
import {
  AlertList,
  ExchangeTrading,
  LiveScreener,
  MarketIntelligence,
  Screener,
  SymbolDetails,
  Watchlist,
} from "./panels";
import { PaperTrading, PaperOrderTicket } from "./paper-trading";
import { BacktestPanel } from './backtest-panel';
import type { BacktestDraft } from '@/lib/backtest';
import { DEFAULT_STRATEGY_SOURCE } from '@/lib/backtest';
import { StrategyRuntime, strategyScope } from '@/lib/strategy-runtime';
import { STRATEGY_EXAMPLES, strategyExample, strategyExampleDocument } from '@/lib/strategy-examples';
import { addChartStrategy, currentChartStrategies } from '@/lib/chart-strategies';
import { assertSupportedStrategy, parseCustomScriptInputs, parseCustomStrategies } from '@/lib/customScript';
import type { PaperAccount } from '@/lib/types';
import {
  GoToDateDialog,
  QuickSettingsDialog,
  ToolbarChoice,
} from "./chart-controls";
import { MarketDataDialog } from "./market-data-dialog";
import { ReplayToolbar } from "./replay-toolbar";
import { PineEditor } from "./pine-editor";
import { MAX_CUSTOM_SCRIPT_INSTANCES, parseCustomScriptDocuments, parseCustomScriptInstances, runCustomScript } from "@/lib/customScript";
import type { CustomScriptDocument } from "@/lib/types";
import { OPAQUE_CUSTOM_SCRIPT_SOURCE, type PublicationDetail } from "@/lib/publications";

type Dialog =
  | "symbol"
  | "add-symbol"
  | "indicators"
  | "alert"
  | "settings"
  | "quick-settings"
  | "go-to-date"
  | "replay-date"
  | "custom-interval"
  | "change-interval"
  | "chart-table"
  | "chart-template"
  | "help"
  | "account"
  | "layouts"
  | "menu"
  | "limits"
  | "data"
  | "drawing-manager"
  | "drawing-settings"
  | "drawing-help"
  | null;
const WORKSPACE_PANELS = [
  { id: "screener", label: "Crypto screener", icon: LayoutGrid },
  { id: "paper", label: "Paper trading", icon: Wallet },
  { id: "tester", label: "Strategy Tester", icon: Activity },
  { id: "alerts", label: "Alert log", icon: Bell },
  { id: "notes", label: "Trading notes", icon: StickyNote },
] as const;
type Panel = typeof WORKSPACE_PANELS[number]['id'];
const EMPTY_CANDLES: Candle[] = [];
type ReplaySnapshot = {
  candles: Candle[];
  interval: Workspace["interval"];
  cutoff: number;
};
const TOOLS: { id: Tool; label: string; icon: typeof MousePointer2 }[] = [
  { id: "cursor", label: "Crosshair / select", icon: Crosshair },
  { id: "trend", label: "Trend line · two clicks", icon: TrendingUp },
  { id: "horizontal", label: "Horizontal line · one click", icon: Minus },
  { id: "fib", label: "Fibonacci retracement · two clicks", icon: List },
  {
    id: "rectangle",
    label: "Rectangle · two clicks",
    icon: RectangleHorizontal,
  },
];

export function WorkspaceApp({
  user,
  accountReady = true,
  onLogout,
  onSignIn,
}: {
  user: User | null;
  accountReady?: boolean;
  onLogout: () => Promise<void>;
  onSignIn: () => void;
}) {
  const {
    workspace: w,
    hydrated,
    hydrate: hydrateStored,
    patch,
    setDrawings,
    undo,
    redo,
    past,
    future,
    arrange,
    activate,
    patchChart,
    linkTimeframes,
  } = useWorkspace();
  const hydrate = useCallback(
    (value: Workspace, preserveHistory = false) => hydrateStored(liveWorkspace(value), preserveHistory),
    [hydrateStored],
  );
  const theme = w.theme === 'dark' ? 'dark' : 'light';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => { delete document.documentElement.dataset.theme; };
  }, [theme]);
  const drawingBaseline = useRef<Workspace['drawings']>([]);
  const restoreBootstrap = useRef<Workspace | null>(null);
  const guestRestoreSource = useRef<'browser' | 'default'>('default');
  const [cloudRestored, setCloudRestored] = useState(false);
  const [restoreRevision, setRestoreRevision] = useState(0);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [pineBuiltins, setPineBuiltins] = useState<CustomScriptDocument[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/pine/builtins').then(response => response.ok ? response.json() : null).then((items?: { name: string; title?: string }[] | null) => {
      if (cancelled || !Array.isArray(items)) return;
      setPineBuiltins(items.map(item => ({ id: item.name, name: item.title || item.name, source: item.name, updatedAt: 0 })));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  // Tick tape draws from the offline tick archive; other providers render the
  // equivalent standard chart instead. The active symbol's provider decides —
  // hoisted above `config` because slots derive from it.
  const item = instrument(w.symbol);
  const providerId = item.market?.provider ?? (item.deltaSymbol ? "delta-india" : "kraken");
  const tickCharts = providerId === 'backtest' || providerId === 'oanda';
  const config = layoutFromWorkspace(w),
    selectedChart = activeChart(config),
    slots = visibleCharts(config).map(slot => tickCharts || slot.chartType !== 'ticks' ? slot : { ...slot, chartType: 'candles' as const });
  const strategyRuntime = useMemo(() => new StrategyRuntime(), [user?.id]);
  useEffect(() => () => strategyRuntime.dispose(), [strategyRuntime]);
  // Persisted layouts may carry chartType 'ticks' from the backtest provider;
  // adapters without a tick archive render candles instead.
  useEffect(() => {
    if (!hydrated || tickCharts || w.chartType !== 'ticks') return;
    patch({ chartType: 'candles' as Workspace["chartType"] });
  }, [hydrated, tickCharts, w.chartType, patch]);
  const namedWatchlists=watchlistState(w);
  const watchedSymbols = useMemo(
    () => [
      ...new Set([
        ...w.watchlist,
        ...Object.keys(
          (w.mode === "live" ? (w.paperLive ?? w.paper) : w.paper).holdings,
        ),
      ]),
    ],
    [w.watchlist, w.mode, w.paper, w.paperLive],
  );
  const market = useMarket(w.symbol, w.interval, w.mode, hydrated, watchedSymbols);
  usePrefetchMarketHistory(w.watchlist,w.interval,w.mode,w.symbol,hydrated&&!!market.data&&!market.loading);
  const alerts = useAlerts(!!user);
  const handles = useRef(new Map<string, ChartHandle>());
  const chart = {
    get current() {
      return handles.current.get(selectedChart.id) ?? null;
    },
  };
  const bus = useRef(new CrosshairSync()).current;
  const registerHandle = useCallback(
    (id: string, handle: ChartHandle | null) => {
      if (handle) handles.current.set(id, handle);
      else handles.current.delete(id);
    },
    [],
  );
  const [layouts, setLayouts] = useState<SavedChartLayout[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);

  const [intervalSeed, setIntervalSeed] = useState('');
  const [indicatorCategory, setIndicatorCategory] = useState<'all' | 'strategies'>('all');
  const [chartContext, setChartContext] = useState<ChartContext | null>(null);
  const lastChartContext = useRef<ChartContext | null>(null);
  const drawingClipboard = useRef<string | null>(null);
  const [cursorLocks, setCursorLocks] = useState<Record<string, { symbol: string; time: number }>>({});
  const [contextAlert, setContextAlert] = useState<{ symbol: string; price: number } | null>(null);
  const [orderDraft, setOrderDraft] = useState<ChartOrderDraft | undefined>(undefined);
  const [tableContext, setTableContext] = useState<ChartContext | null>(null);
  const [chartTemplates, setChartTemplates] = useState<ChartTemplate[]>([]);
  const templateKey = 'firstchartview-chart-templates-v1:' + (user?.id ?? 'guest');
  useEffect(() => { try { setChartTemplates(parseChartTemplates(JSON.parse(localStorage.getItem(templateKey) ?? '[]'))); } catch { setChartTemplates([]); } }, [templateKey]);
  useEffect(() => { if (chartContext && (chartContext.chartId !== selectedChart.id || chartContext.symbol !== w.symbol || chartContext.interval !== w.interval)) setChartContext(null); }, [selectedChart.id, w.symbol, w.interval, chartContext]);
  const [customIntervals, setCustomIntervals] = useState<Interval[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("firstchartview-custom-intervals-v1") ?? "[]",
      );
      if (Array.isArray(saved))
        setCustomIntervals([...new Set(saved.filter(isInterval))].slice(0, 30));
    } catch {
      /* Use standard intervals when storage is unavailable. */
    }
  }, []);
  const [favoriteIntervals, setFavoriteIntervals] = useState<Interval[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("firstchartview-favorite-intervals-v1") ?? "[]",
      );
      if (Array.isArray(saved))
        setFavoriteIntervals([...new Set(saved.filter(isInterval))].slice(0, 30));
    } catch {
      /* Show standard intervals when storage is unavailable. */
    }
  }, []);
  function toggleFavoriteInterval(interval: Interval) {
    const next = favoriteIntervals.includes(interval)
      ? favoriteIntervals.filter(value => value !== interval)
      : [...favoriteIntervals, interval];
    if (next.length > 30) throw new Error('Maximum 30 favorite intervals.');
    setFavoriteIntervals(next);
    try {
      localStorage.setItem("firstchartview-favorite-intervals-v1", JSON.stringify(next));
    } catch {
      /* The favorite only survives this session without browser storage. */
    }
  }
  const [tool, setTool] = useState<Tool>("cursor");
  const [selected, setSelected] = useState<string | null>(null);
  const [helpTool, setHelpTool] = useState<DrawingType>("trend");
  const [side, setSide] = useState<"watchlist" | "alerts" | "market" | "trade">(
    "watchlist",
  );
  const [sidebar, setSidebar] = useState(true);
  const [tradeOrderSide, setTradeOrderSide] = useState<"buy" | "sell">("buy");
  const [paperTicket, setPaperTicket] = useState<{ side: "buy" | "sell"; quantity?: number } | null>(null);
  const [backtestRequest, setBacktestRequest] = useState<{ id: string; strategyId: string; chartId: string } | undefined>();
  const [replayPaper, setReplayPaper] = useState<PaperAccount | null>(null);
  const lastReplayPaperTime = useRef<number | null>(null);
  const featureTracker = useMemo(() => createFeatureEventTracker(), [user?.id]);
  const [sidebarWidth, setSidebarWidth] = useState<number | null>(null);
  const sidebarResize = useRef<{ startX: number; width: number } | null>(null);
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [mobileViewport, setMobileViewport] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 899px)');
    const update = () => setMobileViewport(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const sidebarOpen = mobileViewport ? mobileSidebar : sidebar;
  const [panel, setPanel] = useState<Panel>("screener");
  const [panelOpen, setPanelOpen] = useState(false);
  const [paperMaximized, setPaperMaximized] = useState(false);
  const [customScriptOpen, setCustomScriptOpen] = useState(false);
  const [marketSearchEntry, setMarketSearchEntry] = useState<'options' | 'forex' | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('marketSearch') !== 'delta-options') return;
    setMarketSearchEntry('options'); setDialog('symbol');
    url.searchParams.delete('marketSearch');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, []);
  const [editingCustomScriptId, setEditingCustomScriptId] = useState<string | null>(null);
  const [publishedView,setPublishedView]=useState<{publication:PublicationDetail;viewerId:string|null}|null>(null);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("editor") === "customScript")
      setCustomScriptOpen(true);
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "local">(
    "saved",
  );
  const [savingLayout, setSavingLayout] = useState(false);
  const [autoScale, setAutoScale] = useState(true);
  const [replay, setReplay] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [replaySnapshot, setReplaySnapshot] = useState<ReplaySnapshot | null>(
    null,
  );
  const replayFocusTime = useRef<number | null>(null);
  const [replaySelecting, setReplaySelecting] = useState(false);
  const [replayBusy, setReplayBusy] = useState(false);
  const replayUsage = useRef<{ interval: Interval; index: number; used: boolean } | null>(null);
  useEffect(() => {
    if (!replay || !replaySnapshot || replayBusy || replaySelecting) return;
    const previous = replayUsage.current;
    if (!previous || previous.interval !== replaySnapshot.interval) {
      replayUsage.current = { interval: replaySnapshot.interval, index: replayIndex, used: previous?.used ?? false };
    } else if (!previous.used && previous.index !== replayIndex) {
      previous.used = true;
      recordFeatureEvent('replay_used');
    }
  }, [replay, replaySnapshot?.interval, replayIndex, replayBusy, replaySelecting]);
  const strategyScopes = JSON.stringify(slots.flatMap(slot => (slot.customStrategies ?? []).map(strategy => strategyScope(w.selectedLayoutId ?? undefined, slot.id, slot.symbol, slot.interval, replay && slots.length === 1, strategy.id))));
  useEffect(() => { strategyRuntime.retain(new Set(JSON.parse(strategyScopes))); }, [strategyRuntime, strategyScopes]);
  const [clock, setClock] = useState("");
  const [exporting, setExporting] = useState(false);
  const lastEvents = useRef<Set<string> | null>(null);
  const candles = market.data?.candles ?? EMPTY_CANDLES;
  const quotes = useWatchlistQuotes(watchedSymbols, w.mode, market.data?.quotes, hydrated);
  const quote = quotes.find((q) => q.symbol === w.symbol);
  const replayCandles = replaySnapshot?.candles ?? EMPTY_CANDLES;
  const replayPaperBar = replayCandles[replayIndex];
  const displayedPaperAccount = replay ? (replayPaper ?? { cash: 100000, holdings: {}, orders: [] }) : w.mode === 'demo' ? w.paper : (w.paperLive ?? DEFAULT_WORKSPACE.paper);
  const paperQuotes = replay ? (replayPaperBar ? [{ symbol: w.symbol, price: replayPaperBar.close, open: replayPaperBar.open, high: replayPaperBar.high, low: replayPaperBar.low, volume: replayPaperBar.volume, change: 0 }] : []) : quotes;
  const paperExecutionTime = replay && replayPaperBar ? intervalEnd(replayPaperBar.time, w.interval) * 1000 : undefined;
  const visible = useMemo(
    () =>
      replay
        ? replaySelecting
          ? replayCandles
          : replayCandles.slice(0, replayIndex + 1)
        : candles,
    [candles, replay, replayIndex, replayCandles, replaySelecting],
  );
  useEffect(() => {
    const time = replayFocusTime.current;
    if (!replay) {
      replayFocusTime.current = null;
      return;
    }
    if (time !== null && time <= (visible.at(-1)?.time ?? -Infinity)) {
      chart.current?.goToDate(time);
      replayFocusTime.current = null;
    }
  }, [replay, replayIndex, visible]);
  const last = visible.at(-1);
  const liveProvider =
    item.exchange ?? (item.deltaSymbol ? "Delta Exchange India" : "Kraken");
  const seconds = isSecondsInterval(w.interval, providerId);
  const intervalLabel = formatIntervalLabel(w.interval);
  const providerFrames = Object.fromEntries(
    (
      PROVIDERS.find((provider) => provider.id === providerId)?.timeframes ?? []
    ).map((frame) => [frame, true]),
  );
  // Backtest archive serves only its exact DuckDB frames (seconds vs minutes); Oanda aggregates composite frames.
  const availableInterval = (value: Interval) => providerId === 'backtest'
    ? (Object.hasOwn(providerFrames, timeframeCode(value)) ? value : null)
    : sourceInterval(providerFrames, value);
  const workerHealthy =
    alerts.worker.heartbeat !== null &&
    Date.now() - alerts.worker.heartbeat < 45000;
  const unread = alerts.events.filter((e) => !e.read).length;
  const selectedDrawing = w.drawings.find((d) => d.id === selected);
  const drawingLocked = !!w.drawingsLocked || !!selectedDrawing?.locked;
  const focusDrawingId = useRef<string | null>(null);
  const stale =
    !market.data ||
    !!market.error ||
    Date.now() - market.data.fetchedAt > 45000;

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);
  useEffect(() => { setReplayPaper(replay ? { cash: 100000, holdings: {}, orders: [] } : null); lastReplayPaperTime.current = paperExecutionTime ?? null; }, [replay, w.symbol]);
  useEffect(() => {
    if (replay && paperExecutionTime !== undefined && lastReplayPaperTime.current !== null && paperExecutionTime < lastReplayPaperTime.current && replayPaper?.orders.length) {
      setReplayPaper({ cash: 100000, holdings: {}, orders: [] });
      notify('Replay paper account reset after rewinding. Your live paper account is unchanged.');
    }
    lastReplayPaperTime.current = paperExecutionTime ?? null;
  }, [replay, paperExecutionTime, replayPaper, notify]);
  const paperDisabled = replay ? replayBusy || replaySelecting || !replayPaperBar : stale;
  function updatePaperAccount(paper: PaperAccount) {
    const previous = displayedPaperAccount;
    if (replay) setReplayPaper(paper); else patch(w.mode === 'demo' ? { paper } : { paperLive: paper });
    const fill = paper.orders[0];
    if (fill && !previous.orders.some(order => order.id === fill.id)) {
      featureTracker.recordOnce('paper_order_filled', fill.id, { context: replay ? 'replay' : w.mode });
    }
  }
  const addPublished=useCallback((publication:PublicationDetail)=>{
    try{
      if(!publication.canUse)throw new Error('Author approval is required for this script.');
      const current=useWorkspace.getState().workspace,existing=current.customIndicators??[];
      if(existing.some(v=>v.publication?.id===publication.id&&v.publication.version===publication.selectedVersion)){notify('This published version is already on the chart.');return true;}
      if(existing.length>=MAX_CUSTOM_SCRIPT_INSTANCES)throw new Error(`Add up to ${MAX_CUSTOM_SCRIPT_INSTANCES} CustomScript indicators per chart.`);
      if(current.indicatorsLocked)throw new Error('Unlock indicators before adding a script.');
      patch({customIndicators:parseCustomScriptInstances([...existing,{id:randomId(),scriptId:publication.id,name:publication.title,source:publication.access==='open'?publication.source??OPAQUE_CUSTOM_SCRIPT_SOURCE:OPAQUE_CUSTOM_SCRIPT_SOURCE,inputs:{},publication:{id:publication.id,version:publication.selectedVersion}}])});
      recordFeatureEvent('indicator_added', { indicator_type: 'published' });
      notify('Published indicator added to chart.');return true;
    }catch(e){notify(e instanceof Error?e.message:'Could not add script.');return false;}
  },[notify,patch]);
  useEffect(()=>{
    if(!hydrated)return;
    const params=new URLSearchParams(window.location.search),kind=['addScript','copyScript','viewScript'].find(k=>params.has(k));if(!kind)return;
    const id=params.get(kind)!,version=params.get('version'),abort=new AbortController(),viewerId=user?.id??null;
    requestJson<{publication:PublicationDetail}>('/api/publications/'+encodeURIComponent(id)+(version?'?version='+encodeURIComponent(version):''),{signal:abort.signal}).then(({publication})=>{
      if(abort.signal.aborted)return;
      if(kind==='addScript')addPublished(publication);
      else if(kind==='viewScript'){
        if(publication.source===undefined)throw new Error('This author protects the source code.');
        setPublishedView({publication,viewerId});setEditingCustomScriptId(null);setCustomScriptOpen(true);
      }else{
        if(publication.source===undefined)throw new Error('Protected source cannot be copied.');
        const current=useWorkspace.getState().workspace;
        const credit='// Working copy of '+publication.title+' by @'+publication.author.username+'\n// Original: '+window.location.origin+'/scripts/'+publication.id+'\n// License: '+publication.license+'\n';
        const document={id:randomId(),name:(publication.title+' copy').slice(0,80),source:credit.length+publication.source.length<=20000?credit+publication.source:publication.source,updatedAt:Date.now()};
        patch({customScripts:parseCustomScriptDocuments([document,...(current.customScripts??[])])});setPublishedView(null);setEditingCustomScriptId(document.id);setCustomScriptOpen(true);notify('Working copy saved privately. The original publication is unchanged.');
      }
      const url=new URL(window.location.href);for(const key of ['addScript','copyScript','viewScript','version'])url.searchParams.delete(key);window.history.replaceState(null,'',url.pathname+url.search+url.hash);
    }).catch(e=>{if(!abort.signal.aborted)notify(e.message);});
    return()=>abort.abort();
  },[hydrated,user?.id,addPublished,patch,notify]);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (tool !== "cursor") setReplaySelecting(false);
  }, [tool]);
  useEffect(() => {
    const abort = new AbortController();
    const localFallback = readLocalSavedLayouts();
    if (localFallback.length) setLayouts((current) => (current.length ? current : localFallback));
    requestJson<{ layouts: SavedChartLayout[] }>("/api/layouts", {
      signal: abort.signal,
    })
      .then((result) => {
        setLayouts(result.layouts);
        if (result.layouts.length) writeLocalSavedLayouts(result.layouts);
      })
      .catch((error) => {
        if (!abort.signal.aborted && !(error instanceof RequestError && error.status === 401)) {
          notify(error.message);
        }
      });
    return () => abort.abort();
  }, [user?.id, notify]);
  useEffect(() => {
    bus.setEnabled(config.syncCrosshair);
  }, [bus, config.syncCrosshair]);
  useEffect(() => {
    bus.clear();
  }, [bus, config.arrangement, w.selectedLayoutId, w.symbol, w.interval]);
  useEffect(() => {
    if (slots.length > 1) {
      setReplay(false);
      setPlaying(false);
      setReplaySelecting(false);
      setReplaySnapshot(null);
    }
  }, [slots.length]);
  useEffect(() => {
    if (!market.data || !focusDrawingId.current) return;
    const drawing = w.drawings.find((d) => d.id === focusDrawingId.current);
    if (drawing?.symbol === w.symbol) {
      chart.current?.focusDrawing(drawing);
      setSelected(drawing.id);
      focusDrawingId.current = null;
    }
  }, [market.data, w.symbol, w.drawings]);
  useEffect(() => {
    if (!user) {
      const drawingCache = readDrawingCache(null);
      const preferences = readGuestWorkspacePreferences();
      const query = new URLSearchParams(window.location.search);
      const requested = query.get("symbol") ?? preferences?.symbol ?? drawingCache?.chart?.symbol;
      const symbol =
        requested && isSupportedSymbol(requested) && supportsLiveData(requested)
          ? requested
          : DEFAULT_WORKSPACE.symbol;
      const requestedInterval = query.get("interval") ?? preferences?.interval ?? drawingCache?.chart?.interval;
      const interval = isInterval(requestedInterval) ? requestedInterval : "15";
      const mode = "live";
      const watchlist = [symbol, ...DEFAULT_WORKSPACE.watchlist];
      let customScripts: Workspace["customScripts"] = [],
        customIndicators: Workspace["customIndicators"] = [], customStrategies: Workspace["customStrategies"] = [];
      try {
        const raw = localStorage.getItem("firstchartview-customScript-guest-v1");
        if (raw) {
          const saved = JSON.parse(raw);
          customScripts = parseCustomScriptDocuments(saved.scripts);
          customIndicators = parseCustomScriptInstances(saved.instances);
          customStrategies = parseCustomStrategies(saved.strategies ?? []);
        }
      } catch {
        /* Ignore invalid guest scripts. */
      }
      hydrate({
        ...structuredClone(DEFAULT_WORKSPACE),
        ...preferences,
        symbol,
        interval,
        mode,
        drawings: drawingCache ? cachedDrawings(drawingCache) : [],
        indicators: preferences?.indicators ?? [],
        customScripts,
        customIndicators,
        customStrategies,
        showVolume: preferences?.showVolume ?? true,
        volumeOverlay: preferences?.volumeOverlay ?? true,
        timezone: preferences?.timezone ?? "Asia/Kolkata",
        referenceStyle: preferences?.referenceStyle ?? true,
        watchlist: preferences?.watchlist ?? [...new Set(watchlist)],
      });
      guestRestoreSource.current = preferences || drawingCache || customScripts.length ? 'browser' : 'default';
      return;
    }
    const userId = user.id;
    const controller = new AbortController();
    let cancelled = false;
    setCloudRestored(false); setRestoreError(null);
    async function load() {
      const drawingCache = readDrawingCache(userId);
      let local: { workspace: Workspace; updatedAt: number; dirty?: boolean } | null = null;
      try {
        const raw = localStorage.getItem(workspaceCacheKey(userId));
        if (raw) {
          const value = JSON.parse(raw);
          local = {
            workspace: parseWorkspace(value.workspace),
            updatedAt: Number(value.updatedAt) || 0,
            dirty: value.dirty === true,
          };
        }
      } catch {
        /* A corrupt/blocked browser cache never prevents a server restore. */
      }
      if (!restoreBootstrap.current || !useWorkspace.getState().hydrated) {
        drawingBaseline.current = drawingCache ? cachedDrawings(drawingCache, true) : local?.workspace.drawings ?? [];
        hydrate({ ...(local?.workspace ?? structuredClone(DEFAULT_WORKSPACE)), ...(drawingCache ? { drawings: cachedDrawings(drawingCache) } : {}) });
        restoreBootstrap.current = useWorkspace.getState().workspace;
      }
      try {
        const saved = await restoreWorkspace(controller.signal);
        if (!cancelled && saved.version !== undefined && local?.dirty) { try { localStorage.setItem(workspaceCacheKey(userId)+':draft',JSON.stringify(local)); } catch {} notify('Restored your cloud workspace. Your browser draft has been kept.'); }
        if (!cancelled) {
          const remote = saved.version === undefined && local && local.updatedAt > (saved.updatedAt ?? 0)
              ? local.workspace
              : saved.workspace
                ? parseWorkspace(saved.workspace)
                : (local?.workspace ?? structuredClone(DEFAULT_WORKSPACE));
          const restored = mergeRestoreEdits(liveWorkspace(remote), restoreBootstrap.current!, useWorkspace.getState().workspace);
          drawingBaseline.current = saved.workspace ? parseWorkspace(saved.workspace).drawings : [];
          let drawings = restored.drawings;
          const latestDrawingCache = readDrawingCache(userId) ?? drawingCache;
          if (latestDrawingCache) {
            try {
              const recovered = recoverDrawingCache(drawingBaseline.current, latestDrawingCache);
              drawings = recovered.drawings;
              if (recovered.conflicts) notify('Restored browser drawings and kept newer cloud edits.');
              else if (recovered.recovered) notify('Restored drawings saved in this browser.');
            } catch {
              try { localStorage.setItem(drawingCacheKey(userId) + ':draft', JSON.stringify(drawingCache)); } catch { /* Optional browser storage. */ }
              notify('The combined drawings exceed the chart limit. Your browser drawing draft was kept separately.');
            }
          }
          hydrate({ ...restored, drawings }, true);
          setCloudRestored(true);
          featureTracker.recordOnce('workspace_restored', 'cloud-restore', {
            restore_source: remote === local?.workspace ? 'browser' : saved.workspace ? 'cloud' : local ? 'browser' : 'default',
          });
        }
      } catch (cause) {
        if (!cancelled) {
          setSaveStatus("local");
          setRestoreError("Cloud restore is unavailable. Your changes are saved in this browser.");
          featureTracker.recordOnce('workspace_restore_failed', 'cloud-restore', {
            reason: cause instanceof Error && cause.name === 'WorkspaceRestoreTimeoutError' ? 'timeout' : 'request',
            cache_state: local || drawingCache ? 'available' : 'empty',
          });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [hydrate, notify, user?.id, restoreRevision, featureTracker]);

  useEffect(() => {
    if (accountReady && hydrated && !user) featureTracker.recordOnce('workspace_restored', 'guest-restore', { restore_source: guestRestoreSource.current });
  }, [accountReady, hydrated, user?.id, featureTracker]);

  useEffect(() => {
    const owner = user?.id ?? null;
    // Store notifications run synchronously when a drawing is committed, even
    // if the tab closes before React effects or the cloud-save debounce run.
    const persist = (state: ReturnType<typeof useWorkspace.getState>, previous?: ReturnType<typeof useWorkspace.getState>) => {
      if (!state.hydrated || clientAccountKey() !== (owner ?? 'guest')) return;
      const current = state.workspace;
      if (owner === null && accountReady) cacheGuestWorkspacePreferences(current);
      if (previous?.workspace.drawings === current.drawings && (owner || previous.workspace.symbol === current.symbol && previous.workspace.interval === current.interval)) return;
      cacheDrawings(owner, current.drawings, owner ? drawingBaseline.current : [], owner ? undefined : { symbol: current.symbol, interval: current.interval });
    };
    persist(useWorkspace.getState());
    return useWorkspace.subscribe(persist);
  }, [user?.id, accountReady]);

  useEffect(() => {
    if (hydrated && !user)
      try {
        localStorage.setItem(
          "firstchartview-customScript-guest-v1",
          JSON.stringify({
            scripts: w.customScripts ?? [],
            instances: w.customIndicators ?? [],
            strategies: w.customStrategies ?? [],
          }),
        );
      } catch {
        /* Browser storage may be unavailable. */
      }
  }, [hydrated, user, w.customScripts, w.customIndicators, w.customStrategies]);

  useEffect(() => {
    if (!hydrated || !user) return;
    const controller = new AbortController();
    try {
      localStorage.setItem(
        workspaceCacheKey(user.id),
        JSON.stringify({ workspace: w, updatedAt: Date.now(), dirty: true }),
      );
    } catch {
      /* The server remains the durable store. */
    }
    // Cache edits immediately, but never replace an unread cloud workspace.
    if (!cloudRestored) { setSaveStatus("local"); return; }
    setSaveStatus("saving");
    const timer = setTimeout(async () => {
      try {
        const result = await requestJson<{ updatedAt: number }>(
          "/api/workspace",
          {
            method: "PUT",
            signal: controller.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(w),
          },
        );
        if (!controller.signal.aborted) {
          setSaveStatus("saved");
          featureTracker.recordOnce('workspace_save_succeeded', 'cloud-save');
          drawingBaseline.current = w.drawings;
          const current = useWorkspace.getState();
          if (current.hydrated && clientAccountKey() === user.id) cacheDrawings(user.id, current.workspace.drawings, w.drawings);
          try {
            localStorage.setItem(
              workspaceCacheKey(user.id),
              JSON.stringify({ workspace: w, updatedAt: result.updatedAt, dirty: false }),
            );
          } catch {
            /* Optional browser cache. */
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted) { setSaveStatus("local"); featureTracker.recordOnce('workspace_save_failed', 'cloud-save'); if(cause instanceof Error && cause.message.startsWith('Workspace changed')) notify(cause.message); }
      }
    }, 650);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [w, hydrated, user?.id, cloudRestored, featureTracker]);

  useEffect(() => {
    const tick = () =>
      setClock(
        new Date(
          w.referenceStyle && w.mode === "demo"
            ? referenceTimeForSymbol(w.symbol)
            : Date.now(),
        ).toLocaleTimeString("en-GB", { timeZone: w.timezone ?? "UTC" }),
      );
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [w.timezone, w.referenceStyle, w.mode, w.symbol]);
  useEffect(() => {
    if (!alerts.events.length) return;
    if (lastEvents.current) {
      const fresh = alerts.events.find((e) => !lastEvents.current!.has(e.id));
      if (fresh)
        notify(
          `Price alert: ${fresh.symbol} at ${formatInstrumentPrice(fresh.symbol, fresh.price)} (${fresh.mode})`,
        );
    }
    lastEvents.current = new Set(alerts.events.map((e) => e.id));
  }, [alerts.events, notify]);
  useEffect(() => {
    if (!playing || !replay || replaySelecting || replayBusy) return;
    const timer = setInterval(
      () =>
        setReplayIndex((index) => {
          if (index >= replayCandles.length - 2) {
            setPlaying(false);
            return replayCandles.length - 1;
          }
          return index + 1;
        }),
      1000 / replaySpeed,
    );
    return () => clearInterval(timer);
  }, [
    playing,
    replay,
    replayCandles.length,
    replaySpeed,
    replaySelecting,
    replayBusy,
  ]);
  useEffect(() => {
    setReplay(false);
    setPlaying(false);
    setReplaySelecting(false);
    setReplaySnapshot(null);
    setReplayBusy(false);
    setTool("cursor");
    setSelected(null);
  }, [w.symbol, w.mode, selectedChart.id]);
  useEffect(() => {
    if (!replay || !replaySnapshot || replaySnapshot.interval === w.interval)
      return;
    const controller = new AbortController();
    const previous = replaySnapshot;
    const cursorEnd = intervalEnd(
      previous.candles[replayIndex]?.time ?? previous.candles[0].time,
      previous.interval,
    );
    setPlaying(false);
    setReplaySelecting(false);
    setReplayBusy(true);
    requestJson<{ candles: Candle[] }>(
      `/api/market?symbol=${w.symbol}&interval=${w.interval}&mode=${w.mode}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        const step = intervalMinutes(w.interval) * 60;
        const snapshot = result.candles
          .filter(
            (candle) => intervalEnd(candle.time, w.interval) <= previous.cutoff,
          )
          .map((candle) => ({ ...candle }));
        if (!snapshot.length)
          throw new Error(
            "No loaded history is available for this replay timeframe",
          );
        const index = snapshot.findLastIndex(
          (candle) => intervalEnd(candle.time, w.interval) <= cursorEnd,
        );
        if (index < 0)
          throw new Error(
            "This timeframe’s loaded history starts after the replay cursor",
          );
        setReplaySnapshot({
          candles: snapshot,
          interval: w.interval,
          cutoff: previous.cutoff,
        });
        setReplayIndex(index);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setReplayBusy(false);
          patch({ interval: previous.interval });
          notify(error.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setReplayBusy(false);
      });
    return () => controller.abort();
  }, [replay, w.interval]); // Snapshot/cursor are captured at the explicit timeframe change.
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        !hydrated || dialog || chartContext || target.closest('dialog,[role=menu],[role=textbox],[contenteditable=true]') ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable
      )
        return;
      if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[0-9]$/.test(e.key)) {
        e.preventDefault(); setIntervalSeed(e.key); setDialog('change-interval');
      } else if (e.altKey && e.key.toLowerCase() === 'r') {
        e.preventDefault(); chart.current?.fit(); setAutoScale(true);
      } else if (e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault(); openContextAlert(currentContext());
      } else if (e.altKey && e.shiftKey && ['s', 'b'].includes(e.key.toLowerCase())) {
        e.preventDefault(); openContextOrder(currentContext(), e.key.toLowerCase() === 's' ? 'sell' : 'buy');
      } else if (e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 't') {
        e.preventDefault(); openContextOrder(currentContext(), 'buy');
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'c' && selectedDrawing) {
        e.preventDefault(); const text = copyDrawingPayload(selectedDrawing); drawingClipboard.current = text; void navigator.clipboard?.writeText(text).then(() => notify('Drawing copied.')).catch(() => notify('Drawing copied for pasting in this tab.'));
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault(); void pasteDrawing(currentContext());
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialog("symbol");
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !w.drawingsLocked
      ) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "y" &&
        !w.drawingsLocked
      ) {
        e.preventDefault();
        redo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        setDialog("layouts");
      } else if (e.altKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        setDialog("go-to-date");
      } else if (
        replay &&
        !replaySelecting &&
        !replayBusy &&
        e.code === "Space" &&
        target.tagName !== "BUTTON"
      ) {
        e.preventDefault();
        if (replayIndex < replayCandles.length - 1)
          setPlaying((value) => !value);
      } else if (
        replay &&
        !replaySelecting &&
        !replayBusy &&
        e.key === "ArrowRight"
      ) {
        e.preventDefault();
        setPlaying(false);
        setReplayIndex((index) =>
          Math.min(replayCandles.length - 1, index + 1),
        );
      } else if (e.key === "/") {
        e.preventDefault();
        setDialog("indicators");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveCurrentLayout();
      } else if (e.key === "Enter") {
        e.preventDefault();
        chart.current?.finishDrawing();
      } else if (e.key === "Escape") {
        chart.current?.cancelDrawing();
        setReplaySelecting(false);
        setTool("cursor");
        setSelected(null);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selected &&
        !drawingLocked
      ) {
        e.preventDefault();
        setDrawings(w.drawings.filter((d) => d.id !== selected));
        setSelected(null);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [
    dialog,
    hydrated,
    chartContext,
    selected,
    w.drawings,
    w.drawingsLocked,
    drawingLocked,
    setDrawings,
    undo,
    redo,
    replay,
    replaySelecting,
    replayBusy,
    replayIndex,
    replayCandles.length,
    w.symbol,
    w.interval,
    selectedChart.id,
  ]);

  function changeInterval(interval: Interval) {
    if (!availableInterval(interval)) throw new Error('This exchange cannot supply candles for this interval.');
    if (!INTERVALS.some(choice => choice.value === interval) && !customIntervals.includes(interval)) {
      if (customIntervals.length >= 30) throw new Error('Maximum 30 custom intervals.');
      const next = [...customIntervals, interval]; setCustomIntervals(next);
      try { localStorage.setItem('firstchartview-custom-intervals-v1', JSON.stringify(next)); } catch { /* The selected interval still works. */ }
    }
    patch({ interval });
  }
  function currentContext(): ChartContext {
    const prior = lastChartContext.current;
    if (prior?.chartId === selectedChart.id && prior.symbol === w.symbol && prior.interval === w.interval) return prior;
    return { chartId: selectedChart.id, symbol: w.symbol, interval: w.interval, x: 0, y: 0, price: quote?.price ?? last?.close ?? null, time: last?.time ?? null, lastPrice: quote?.price ?? last?.close ?? null, candles: visible };
  }
  function openContextAlert(context: ChartContext) {
    if (!user) { requireAccount(); return; }
    if (context.price === null) { notify('Wait for a chart price before adding an alert.'); return; }
    setContextAlert({ symbol: context.symbol, price: context.price }); setDialog('alert');
  }
  function openContextOrder(context: ChartContext, side: 'buy' | 'sell') {
    if (context.price === null) { notify('Wait for a chart price before adding an order.'); return; }
    selectChart(context.chartId); setPaperTicket(null); setTradeOrderSide(side);
    setOrderDraft({ id: randomId(), side, type: contextualOrderType(side, context.price, context.lastPrice), amount: 1, price: Number(context.price.toPrecision(12)) });
    setSide('trade'); setSidebar(true); setMobileSidebar(true); setSidebarWidth(324); setPanelOpen(false);
  }
  async function pasteDrawing(context: ChartContext) {
    if (w.drawingsLocked) { notify('Unlock drawings to paste.'); return; }
    if (context.price === null || context.time === null) { notify('Choose a position on the price chart before pasting.'); return; }
    try {
      let text: string;
      try { text = await navigator.clipboard.readText(); } catch { if (!drawingClipboard.current) throw new Error('Clipboard access is unavailable. Copy a chart drawing in this tab first.'); text = drawingClipboard.current; }
      const additions = pastedDrawings(text, { symbol: context.symbol, chartId: context.chartId, layoutId: w.selectedLayoutId ?? undefined, time: context.time, price: context.price });
      const current = useWorkspace.getState().workspace.drawings;
      setDrawings(parseDrawings([...current, ...additions])); setSelected(additions[0].id); notify('Drawing pasted.');
    } catch (cause) { notify(cause instanceof SyntaxError ? 'Clipboard does not contain a copied chart drawing.' : cause instanceof Error ? cause.message : 'Could not paste drawing.'); }
  }
  function contextAction(action: ChartContextAction, templateId?: string) {
    const context = chartContext; if (!context) return;
    setChartContext(null);
    if (action === 'reset') { handles.current.get(context.chartId)?.fit(); setAutoScale(true); }
    else if (action === 'copy-price' && context.price !== null) { drawingClipboard.current = null; if (navigator.clipboard) void navigator.clipboard.writeText(formatInstrumentPrice(context.symbol, context.price)).then(() => notify('Price copied.')).catch(() => notify('Clipboard access is unavailable.')); else notify('Clipboard access is unavailable.'); }
    else if (action === 'paste') void pasteDrawing(context);
    else if (action === 'alert') openContextAlert(context);
    else if (action === 'buy' || action === 'sell' || action === 'order') openContextOrder(context, action === 'sell' ? 'sell' : 'buy');
    else if (action === 'lock' && context.time !== null) setCursorLocks(current => { const next = { ...current }; if (next[context.chartId]?.symbol === context.symbol) delete next[context.chartId]; else next[context.chartId] = { symbol: context.symbol, time: context.time! }; return next; });
    else if (action === 'table') { setTableContext(context); setDialog('chart-table'); }
    else if (action === 'objects') setDialog('drawing-manager');
    else if (action === 'save-template') setDialog('chart-template');
    else if (action === 'apply-template') { const template = chartTemplates.find(value => value.id === templateId); if (template && !w.indicatorsLocked) { patchChart(context.chartId, { ...template.settings, chartStyleSettings: template.settings.chartStyleSettings, indicatorSettings: template.settings.indicatorSettings, customIndicators: template.settings.customIndicators ?? [], customStrategies: template.settings.customStrategies ?? [] }); notify('Chart template applied.'); } }
    else if (action === 'remove-indicators' && !w.indicatorsLocked) patchChart(context.chartId, { indicators: [], customIndicators: [], customStrategies: [], showVolume: false });
    else if (action === 'settings') setDialog('settings');
  }
  function saveChartTemplate(name: string) {
    if (!name) throw new Error('Enter a template name.');
    const existing = chartTemplates.find(template => template.name.toLowerCase() === name.toLowerCase());
    if (!existing && chartTemplates.length >= 20) throw new Error('Maximum 20 chart templates.');
    const template = { id: existing?.id ?? randomId(), name, settings: chartTemplateSettings(selectedChart) };
    const next = [...chartTemplates.filter(value => value.id !== template.id), template];
    localStorage.setItem(templateKey, JSON.stringify(next)); setChartTemplates(next); notify('Chart template saved.');
  }

  function selectSymbol(symbol: string) {
    const target = instrument(symbol);
    if (!supportsLiveData(symbol)) {
      notify("Choose a market with a connected live feed.");
      return;
    }
    const nextFrames = target.market
      ? Object.fromEntries(
          (
            PROVIDERS.find(
              (provider) => provider.id === target.market!.provider,
            )?.timeframes ?? []
          ).map((frame) => [frame, true]),
        )
      : null;
    const nextSeconds = target.market
      ? isSecondsInterval(w.interval, target.market.provider)
      : false;
    const exactAdapter = target.market?.provider === 'backtest';
    const intervalSupported = !target.market || !nextFrames
      ? true
      : exactAdapter
        ? Object.hasOwn(nextFrames, timeframeCode(w.interval))
        : !!sourceInterval(nextFrames, w.interval);
    patch({
      symbol,
      mode: "live",
      ...(target.market
        ? {
            interval: intervalSupported
              ? w.interval
              : (target.market.intervals.includes('15') ? '15' : target.market.intervals[0] ?? "60"),
          }
        : {}),
    });
    setMobileSidebar(false);
  }
  function selectChart(id: string) {
    if (id !== selectedChart.id) {
      setTool("cursor");
      setSelected(null);
      activate(id);
    }
  }
  function requireAccount() {
    setDialog(null);
    onSignIn();
  }
  function toggleIndicator(indicator: Indicator) {
    if (!w.indicatorsLocked) {
      patch({
        indicators: w.indicators.includes(indicator)
          ? w.indicators.filter((i) => i !== indicator)
          : [...w.indicators, indicator],
      });
      if (!w.indicators.includes(indicator)) recordFeatureEvent('indicator_added', { indicator_type: 'built_in' });
    }
  }
  function openPanel(next: Panel) {
    if (!user && next !== "screener" && next !== 'tester') {
      requireAccount();
      return;
    }
    if(next==='paper' && (panel !== next || !panelOpen))recordFeatureEvent('start_paper_trading');
    setPanel(next);
    setPanelOpen(panel === next ? !panelOpen : true);
    if (next === "alerts")
      void requestJson("/api/alerts", { method: "PATCH" })
        .then(alerts.refresh)
        .catch((e) => notify(e.message));
  }
  function openChartStrategy(chartId: string, strategyId: string) {
    selectChart(chartId); setBacktestRequest({ id: randomId(), strategyId, chartId });
    setCustomScriptOpen(false); setPanel('tester'); setPanelOpen(true);
  }
  function attachStrategy(draft: BacktestDraft) {
    const current = useWorkspace.getState().workspace;
    const document = { ...draft, updatedAt: Date.now() };
    const added = addChartStrategy(current, selectedChart.id, document);
    const isNew = !currentChartStrategies(current).some(strategy => strategy.scriptId === document.id);
    const scripts = parseCustomScriptDocuments([document, ...(current.customScripts ?? []).filter(script => script.id !== document.id)]);
    patch({ customScripts: scripts, multiChart: added.workspace.multiChart, customStrategies: added.workspace.customStrategies });
    recordFeatureEvent('try_strategy');
    if (isNew) recordFeatureEvent('strategy_added');
    openChartStrategy(selectedChart.id, added.strategy.id);
  }
  function addLibraryStrategy(document: import('@/lib/types').CustomScriptDocument) {
    try {
      const current = useWorkspace.getState().workspace;
      const existing = currentChartStrategies(current).find(strategy => strategy.scriptId === document.id || strategy.source === document.source);
      if (existing) openChartStrategy(layoutFromWorkspace(current).activeChartId, existing.id);
      else {
        const builtin = STRATEGY_EXAMPLES.some(example => example.id === document.id);
        const saved = builtin ? (current.customScripts ?? []).find(script => script.source === document.source && !currentChartStrategies(current).some(strategy => strategy.scriptId === script.id && strategy.source !== script.source)) : undefined;
        attachStrategy(saved ?? { ...document, id: builtin ? randomId() : document.id });
      }
      setDialog(null);
    } catch (cause) { notify(cause instanceof Error ? cause.message : 'Could not add strategy.'); }
  }
  useEffect(() => {
    if (!accountReady || !hydrated || user && !cloudRestored && !restoreError) return;
    const url = new URL(window.location.href), action = url.searchParams.has('addStrategy') ? 'addStrategy' : url.searchParams.has('viewStrategy') ? 'viewStrategy' : null;
    if (!action) return;
    const example = strategyExample(url.searchParams.get(action)!);
    url.searchParams.delete(action); window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    if (!example) { notify('Strategy example not found.'); return; }
    if (action === 'addStrategy') addLibraryStrategy(strategyExampleDocument(example));
    else { setPublishedView(null); setEditingCustomScriptId(example.id); setCustomScriptOpen(true); }
  }, [accountReady, hydrated, user?.id, cloudRestored, restoreError]);
  function updateChartStrategy(id: string, source: string, inputs: Record<string, import('@/lib/types').CustomScriptInputValue>) {
    const current = useWorkspace.getState().workspace;
    if (current.indicatorsLocked) throw new Error('Unlock chart scripts before updating a strategy.');
    assertSupportedStrategy(source);
    const existing = currentChartStrategies(current);
    const strategy = existing.find(strategy => strategy.id === id);
    if (!strategy) throw new Error('This strategy is no longer on the selected chart.');
    const next = parseCustomStrategies(existing.map(value => value.id === id ? { ...value, source, inputs: parseCustomScriptInputs(inputs) } : value));
    const scripts = (current.customScripts ?? []).map(script => script.id === strategy.scriptId ? { ...script, source, updatedAt: Date.now() } : script);
    patch({ customStrategies: next, customScripts: parseCustomScriptDocuments(scripts) });
    setBacktestRequest({ id: randomId(), strategyId: id, chartId: selectedChart.id });
  }
  function openAlerts() {
    if (!user) {
      requireAccount();
      return;
    }
    setSide("alerts");
    setSidebar(true);
    setMobileSidebar(true);
    void requestJson("/api/alerts", { method: "PATCH" })
      .then(alerts.refresh)
      .catch((e) => notify(e.message));
  }
  async function deleteAlert(id: string) {
    try {
      await requestJson(`/api/alerts?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await alerts.refresh();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Delete failed");
    }
  }
  function beginReplay() {
    if (slots.length > 1) return;
    if (replay) exitReplay();
    else if (candles.length > 1) {
      const completed =
        w.mode === "live"
          ? candles.filter(
              (candle) =>
                intervalEnd(candle.time, w.interval) <= Date.now() / 1000,
            )
          : candles;
      if (!completed.length) {
        notify("Wait for a completed candle before starting replay.");
        return;
      }
      const snapshot = completed.map((candle) => ({ ...candle }));
      setReplaySnapshot({
        candles: snapshot,
        interval: w.interval,
        cutoff: intervalEnd(snapshot.at(-1)!.time, w.interval),
      });
      setReplayIndex(Math.max(0, snapshot.length - 70));
      replayUsage.current = { interval: w.interval, index: Math.max(0, snapshot.length - 70), used: false };
      setReplaySelecting(false);
      setPlaying(false);
      setReplay(true);
      recordFeatureEvent('replay_started');
      chart.current?.cancelDrawing();
      setTool("cursor");
      setSelected(null);
    }
  }
  const entryPanelHandled = useRef(false);
  useEffect(() => {
    if(entryPanelHandled.current||!accountReady||!hydrated||!market.data||user&&!cloudRestored&&!restoreError)return;
    const url=new URL(window.location.href),entry=url.searchParams.get('panel');
    if(!['paper','replay','tester'].includes(entry??''))return;
    if(entry==='replay'&&(candles.length<=1||slots.length>1))return;
    entryPanelHandled.current=true;
    if(entry==='paper') { openPanel('paper'); if(!user)return; }
    else if(entry==='tester'){setPanel('tester');setPanelOpen(true);}
    else beginReplay();
    url.searchParams.delete('panel');window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
  },[accountReady,hydrated,market.data,user?.id,cloudRestored,restoreError,candles.length,slots.length]);
  function exitReplay() {
    replayUsage.current = null;
    setReplay(false);
    setPlaying(false);
    setReplaySelecting(false);
    setReplaySnapshot(null);
    setReplayBusy(false);
  }
  function selectReplayBar(time: number) {
    const index = replayCandles.findIndex((candle) => candle.time === time);
    if (index < 0) return;
    setReplayIndex(index);
    setReplaySelecting(false);
    setPlaying(false);
  }
  function seekReplay(index: number) {
    if (!replayCandles.length) return;
    const bounded = Math.max(0, Math.min(replayCandles.length - 1, index)),
      time = replayCandles[bounded].time;
    replayFocusTime.current = time;
    if (bounded <= replayIndex) {
      chart.current?.goToDate(time);
      replayFocusTime.current = null;
    }
    setPlaying(false);
    setReplaySelecting(false);
    setReplayIndex(bounded);
  }
  function setRange(days: number | null) {
    chart.current?.range(days);
    if (
      days !== null &&
      candles.length > 1 &&
      candles.at(-1)!.time - candles[0].time < days * 86400
    )
      notify(
        "Showing all loaded history. This feed has fewer bars than the selected range.",
      );
  }
  function navigateToDate(time: number) {
    if (
      !candles.length ||
      time < candles[0].time ||
      time > candles.at(-1)!.time ||
      !chart.current
    )
      return false;
    return chart.current.goToDate(time);
  }
  async function saveCurrentLayout() {
    const existing = layouts.find((layout) => layout.id === w.selectedLayoutId);
    if (!existing) {
      setDialog("layouts");
      return;
    }
    if (savingLayout) return;
    setSavingLayout(true);
    const snapshot = extractLayoutSnapshot(w);
    try {
      let saved: SavedChartLayout;
      try {
        const result = await requestJson<{ layout: SavedChartLayout }>(
          `/api/layouts?id=${encodeURIComponent(existing.id)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: existing.name, config, workspace: w, snapshot }),
          },
        );
        saved = result.layout;
      } catch (cause) {
        if (cause instanceof RequestError && cause.status === 401) {
          saved = upsertLocalSavedLayout(existing.id, { name: existing.name, config, snapshot });
        } else {
          throw cause;
        }
      }
      setLayouts((list) => {
        const next = list.map((layout) => (layout.id === saved.id ? saved : layout));
        writeLocalSavedLayouts(next);
        return next;
      });
      notify(`Layout “${saved.name}” saved.`);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Layout save failed");
    } finally {
      setSavingLayout(false);
    }
  }
  function showSidebar() {
    if (window.innerWidth < 900) setMobileSidebar((s) => !s);
    else { setSidebar((s) => !s); setMobileSidebar(false); }
  }
  function removeObjects(
    target: "drawings" | "indicators" | "both" = "drawings",
  ) {
    if (
      target !== "indicators" &&
      w.drawingsLocked &&
      !w.removeLockedDrawings
    ) {
      notify("Unlock drawings before removing them.");
      return;
    }
    if (target !== "drawings" && w.indicatorsLocked) {
      notify("Unlock indicators before removing them.");
      return;
    }
    const drawingNoun = w.removeLockedDrawings
      ? "drawings (including locked drawings)"
      : "unlocked drawings";
    if (
      !window.confirm(
        `Remove ${target === "both" ? `${drawingNoun} and indicators` : target === "drawings" ? drawingNoun : "indicators"} for ${w.symbol}?`,
      )
    )
      return;
    if (target !== "indicators") {
      setDrawings(
        w.drawings.filter(
          (d) =>
            d.symbol !== w.symbol ||
            (d.locked && !w.removeLockedDrawings) ||
            (d.chartId &&
              (d.chartId !== selectedChart.id ||
                (d.layoutId ?? "unnamed") !==
                  (w.selectedLayoutId ?? "unnamed"))),
        ),
      );
      setSelected(null);
    }
    if (target !== "drawings")
      patch({ indicators: [], showVolume: false, indicatorsHidden: false });
  }
  function syncDrawings(enabled: boolean) {
    if (w.drawingsLocked) {
      notify("Unlock drawings before changing their scope.");
      return;
    }
    setDrawings(
      w.drawings.map((d) => {
        if (d.symbol !== w.symbol || d.locked) return d;
        if (enabled) {
          const { chartId: _chart, layoutId: _layout, ...drawing } = d;
          return drawing;
        }
        return d.chartId
          ? d
          : {
              ...d,
              chartId: selectedChart.id,
              layoutId: w.selectedLayoutId ?? "unnamed",
            };
      }),
    );
    patch({ drawingSync: enabled ? "symbol" : "chart" });
  }

  const overlay = (
    <>
      {!!w.favoriteDrawingTools?.length && (
        <nav className="drawing-favorites" aria-label="Favorite drawing tools">
          {w.favoriteDrawingTools.map((id) => (
            <IconButton
              key={id}
              icon={DRAWING_TOOL_ICONS[id]}
              label={`Draw ${DRAWING_SPECS[id].name}`}
              active={tool === id}
              onClick={() => {
                chart.current?.cancelDrawing();
                setTool(id);
                setSelected(null);
                patch({ drawingsHidden: false, positionsHidden: false });
              }}
            />
          ))}
        </nav>
      )}
      {tool !== "cursor" && (
        <div className="drawing-hint">
          <MousePointer2 size={14} />
          {toolHint(tool)}
          <span className="drawing-placement-mode">
            {(w.drawingMagnetMode ?? (w.drawingMagnet ? "strong" : "off")) ===
            "off"
              ? "Exact pointer"
              : "Candle magnet on"}
          </span>
          {(w.drawingMagnetMode ?? (w.drawingMagnet ? "strong" : "off")) !==
            "off" && (
            <button
              onClick={() => {
                chart.current?.cancelDrawing();
                patch({ drawingMagnet: false, drawingMagnetMode: "off" });
              }}
            >
              Use exact pointer
            </button>
          )}
          <kbd>Esc</kbd>
        </div>
      )}
      {selectedDrawing && tool === "cursor" && (
        <div className="drawing-editbar">
          <Grip size={16} />
          <span>{DRAWING_SPECS[selectedDrawing.type].name}</span>
          {(selectedDrawing.type === "text" ||
            selectedDrawing.type === "note") && (
            <input
              aria-label="Drawing text"
              value={selectedDrawing.text ?? ""}
              disabled={drawingLocked}
              maxLength={500}
              onChange={(e) =>
                setDrawings(
                  w.drawings.map((d) =>
                    d.id === selected ? { ...d, text: e.target.value } : d,
                  ),
                )
              }
            />
          )}
          {["#2962ff", "#089981", "#f23645", "#8b5cf6"].map((color) => (
            <button
              key={color}
              disabled={drawingLocked}
              className={`color-swatch ${selectedDrawing.color === color ? "selected" : ""}`}
              style={{ background: color }}
              aria-label={`Set drawing color ${color}`}
              onClick={() =>
                setDrawings(
                  w.drawings.map((d) =>
                    d.id === selected ? { ...d, color } : d,
                  ),
                )
              }
            />
          ))}
          <IconButton
            icon={Settings}
            label="Edit drawing settings"
            disabled={drawingLocked}
            onClick={() => setDialog("drawing-settings")}
          />
          <IconButton
            icon={Copy}
            label="Duplicate selected drawing"
            disabled={!!w.drawingsLocked}
            onClick={() => {
              try {
                const copy = {
                  ...structuredClone(selectedDrawing),
                  id: randomId(),
                  locked: false,
                };
                setDrawings(parseDrawings([...w.drawings, copy]));
                setSelected(copy.id);
              } catch (error) {
                notify((error as Error).message);
              }
            }}
          />
          <IconButton
            icon={Trash2}
            label="Delete selected drawing"
            disabled={drawingLocked}
            onClick={() => {
              setDrawings(w.drawings.filter((d) => d.id !== selected));
              setSelected(null);
            }}
          />
          <IconButton
            icon={X}
            label="Deselect drawing"
            onClick={() => setSelected(null)}
          />
        </div>
      )}
    </>
  );
  return (
    <main
      className={`workspace-shell ${!user ? "guest-workspace" : ""} ${w.referenceStyle ? "reference-workspace" : ""}`}
    >
      <header className="topbar">
        <button
          className="brand-button"
          aria-label={user ? "Account menu" : "Sign in"}
          title={
            user ? `Account: ${user.username}` : "Visitor · sign in to save"
          }
          onClick={() => (user ? setDialog("account") : onSignIn())}
        >
          <span className="reference-avatar">
            {user?.displayName[0].toUpperCase() ?? "V"}
          </span>
        </button>
        <button
          className="symbol-search toolbar-button"
          aria-label={`Search symbols — ${w.symbol}`}
          onClick={() => setDialog("symbol")}
          title={(item.display ?? w.symbol)+" · Symbol search · Ctrl/⌘ K"}
        >
          <strong>{item.display ?? w.symbol}</strong>
          <ChartBarsIcon size={16} />
        </button>
        <button
          className="market-feed-button"
          aria-label="Market data source settings"
          onClick={() => setDialog("data")}
        >
          <span
            className={`status-dot ${w.mode === "live" && ["live","live-quotes"].includes(market.streamStatus) ? "green" : "orange"}`}
          />
          <span>
            {w.mode === "demo"
              ? "Sample"
              : market.streamStatus === "expired"
                ? "Expired"
                : market.streamStatus === "live"
                ? "Live"
                : market.streamStatus === "live-quotes"
                  ? "Quotes"
                  : market.streamStatus === "polling"
                    ? "REST"
                    : market.streamStatus === "offline"
                      ? "Offline"
                      : market.streamStatus === "reconnecting"
                        ? "Reconnecting"
                        : "Waiting for data"}
          </span>
        </button>
        <span className="toolbar-divider" />
        <IconButton
          icon={CirclePlus}
          label="Add chart"
          onClick={() => {
            arrange(slots.length === 1 ? "two-columns" : "four-grid");
            setDialog("layouts");
          }}
        />
        <ToolbarChoice
          className="timeframe-picker"
          disabled={!hydrated}
          label="Chart timeframe"
          value={w.interval}
          choices={intervalChoices(w.interval, customIntervals, favoriteIntervals, providerId).map(
            (choice) => ({
              ...choice,
              disabled: !availableInterval(choice.value),
              reason: !availableInterval(choice.value)
                ? "No compatible source interval on this provider."
                : availableInterval(choice.value) === choice.value
                  ? undefined
                  : seconds
                    ? "Built from a smaller seconds frame in this archive."
                    : "Built from smaller candles on this exchange.",
            }),
          )}
          onCustomInterval={() => setDialog("custom-interval")}
          favoriteIntervals={favoriteIntervals}
          onToggleFavoriteInterval={(interval) => toggleFavoriteInterval(interval as Interval)}
          onChange={(value) =>
            patch({ interval: value as Workspace["interval"] })
          }
        />
        <span className="toolbar-divider" />
        <ToolbarChoice
          className="chart-style"
          disabled={!hydrated}
          label="Chart type"
          value={w.chartType}
          choices={CHART_TYPE_CHOICES}
          tickCharts={tickCharts}
          icon={<ChartStyleIcon type={w.chartType} size={21} />}
          onChange={(value) =>
            patch({ chartType: value as Workspace["chartType"] })
          }
        />
        <span className="toolbar-divider" />
        <button
          className="toolbar-button"
          aria-label="Indicators"
          onClick={() => { setIndicatorCategory('all'); setDialog("indicators"); }}
        >
          <IndicatorsIcon size={22} />
          <span>Indicators</span>
          <ChevronDown size={12} />
        </button>
        <button
          className="toolbar-button"
          aria-label="Alert"
          onClick={() => (user ? setDialog("alert") : requireAccount())}
          disabled={!quote}
        >
          <AlertCreateIcon size={22} />
          <span>Alert</span>
        </button>
        <button
          className={`toolbar-button replay-toggle ${replay ? "active" : ""}`}
          aria-label="Replay"
          title={
            slots.length > 1 ? "Replay requires a single-chart view" : "Replay"
          }
          aria-pressed={replay}
          onClick={beginReplay}
          disabled={candles.length <= 1 || slots.length > 1}
        >
          <ReplayIcon size={18} />
          <span>Replay</span>
        </button>
        <span className="toolbar-divider undo-divider" />
        <div className="undo-buttons">
          <IconButton
            icon={Undo2}
            label="Undo last drawing"
            disabled={!past.length || !!w.drawingsLocked}
            onClick={() => {
              undo();
              notify("Drawing change undone.");
            }}
          />
          <IconButton
            icon={Redo2}
            label="Redo last drawing"
            disabled={!future.length || !!w.drawingsLocked}
            onClick={() => {
              redo();
              notify("Drawing change restored.");
            }}
          />
        </div>
        <div className="toolbar-spacer" />
        <IconButton
          icon={Square}
          label="Chart layouts"
          onClick={() => setDialog("layouts")}
        />
        <div className="layout-status">
          <button
            title={
              saveStatus === "saving"
                ? "Saving workspace…"
                : saveStatus === "local"
                  ? "Saved in this browser"
                  : "Manage saved chart layouts"
            }
            aria-label="Manage saved chart layouts"
            onClick={() => setDialog("layouts")}
          >
            {layouts.find((l) => l.id === w.selectedLayoutId)?.name ??
              "Unnamed"}
            <ChevronDown size={11} />
          </button>
          <button
            className="inline-save"
            aria-label="Save chart layout"
            disabled={savingLayout}
            onClick={() => void saveCurrentLayout()}
          >
            {savingLayout ? "Saving…" : "Save"}
          </button>
        </div>
        <IconButton
          icon={Save}
          label="Save chart layout"
          className="mobile-save-layout"
          disabled={savingLayout}
          onClick={() => void saveCurrentLayout()}
        />
        <span className="toolbar-divider" />
        <IconButton
          icon={QuickSettingsIcon}
          label="Quick chart settings"
          onClick={() => setDialog("quick-settings")}
        />
        <IconButton
          icon={SettingsHexIcon}
          label="Chart settings"
          onClick={() => setDialog("settings")}
        />
        <IconButton
          icon={FullscreenIcon}
          label="Fullscreen chart"
          onClick={() => {
            void (
              document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen()
            ).catch(() => notify("Fullscreen unavailable"));
          }}
        />
        <IconButton
          icon={Camera}
          label="Download chart PNG"
          disabled={!candles.length || exporting}
          onClick={async () => {
            setExporting(true);
            try {
              await chart.current?.screenshot();
            } catch {
              notify("Chart export failed. Please retry.");
            } finally {
              setExporting(false);
            }
          }}
        />
        <IconButton
          icon={IdeaIcon}
          label="Trading journal"
          onClick={() => openPanel("notes")}
        />
        <button
          className="trade-pill"
          onClick={() => {
            setPaperTicket(null);
            setOrderDraft(undefined); setTradeOrderSide("buy");
            setSide("trade");
            setSidebar(true);
            setMobileSidebar(true);
            setSidebarWidth(324);
            setPanelOpen(false);
          }}
          title="Open trade ticket"
        >
          Trade
        </button>
      </header>

      <div
        className={`workspace-body ${!sidebar ? "sidebar-hidden" : ""}`}
        style={
          sidebarWidth && sidebar
            ? {
                gridTemplateColumns: `54px minmax(0,1fr) ${sidebarWidth}px 46px`,
              }
            : undefined
        }
      >
        <DrawingToolbar
          tool={tool}
          onTool={(next) => {
            chart.current?.cancelDrawing();
            setTool(next);
            setSelected(null);
            if (next !== "cursor")
              patch({ drawingsHidden: false, positionsHidden: false });
          }}
          workspace={w}
          patch={patch}
          currentChartId={selectedChart.id}
          onHelp={(id) => {
            setHelpTool(id);
            setDialog("drawing-help");
          }}
          remove={removeObjects}
          onSync={syncDrawings}
          manage={() => setDialog("drawing-manager")}
          zoom={(factor) => chart.current?.zoom(factor)}
          resetView={() => chart.current?.fit()}
        />

        <section className="chart-workspace" aria-label="Chart workspace">
          <div
            className={`chart-grid grid-${config.arrangement}`}
            data-testid="chart-grid"
            data-arrangement={config.arrangement}
          >
            {slots.map((slot, index) => (
              <ChartPane
                key={slot.id}
                config={
                  replay && replaySnapshot
                    ? { ...slot, interval: replaySnapshot.interval }
                    : slot
                }
                index={index}
                active={slot.id === selectedChart.id}
                compact={slots.length > 1}
                mode={w.mode}
                primaryMarket={market}
                strategyRuntime={strategyRuntime}
                historyPaused={dialog !== null}
                replayIndex={replay && slots.length === 1 ? replayIndex : null}
                replayCandles={replay ? replayCandles : undefined}
                replaySelecting={replay && replaySelecting}
                onReplaySelect={selectReplayBar}
                drawings={w.drawings}
                drawingSettings={w}
                drawingDefaults={w.drawingDefaults}
                magnetMode={w.drawingMagnetMode}
                cursorMode={w.cursorMode}
                snapToIndicators={w.snapToIndicators}
                theme={w.theme}
                indicatorsHidden={w.indicatorsHidden}
                indicatorsLocked={w.indicatorsLocked}
                valuesOnLongPress={w.valuesOnLongPress}
                lockedCursorTime={cursorLocks[slot.id]?.symbol === slot.symbol ? cursorLocks[slot.id].time : null}
                onContextMenu={context => { selectChart(context.chartId); lastChartContext.current = context; setChartContext(context); }}
                positionsHidden={w.positionsHidden}
                drawingSync={w.drawingSync}
                layoutId={w.selectedLayoutId ?? undefined}
                onEditDrawing={(id) => {
                  setSelected(id);
                  setDialog("drawing-settings");
                }}
                onDrawingError={notify}
                tool={tool}
                selected={selected}
                overlay={slot.id === selectedChart.id ? overlay : null}
                bus={bus}
                sidebar={sidebarOpen}
                onSidebar={showSidebar}
                onActivate={selectChart}
                onSymbolSearch={(id) => {
                  selectChart(id);
                  setDialog("symbol");
                }}
                onPatch={patchChart}
                onDrawings={setDrawings}
                onSelect={setSelected}
                onComplete={() => {
                  if (
                    !w.stayInDrawingMode ||
                    ["ruler", "zoom-select"].includes(tool)
                  )
                    setTool("cursor");
                }}
                onPaper={(orderSide) => {
                  if (w.mode === "live") {
                    setOrderDraft(undefined);
                    setPaperTicket(null);
                    selectChart(slot.id);
                    setTradeOrderSide(orderSide);
                    setSide("trade");
                    setSidebar(true);
                    setMobileSidebar(true);
                    setSidebarWidth(324);
                    setPanelOpen(false);
                  } else if (!user) requireAccount();
                  else {
                    setPanel("paper");
                    setPanelOpen(true);
                  }
                }}
                onHandle={registerHandle}
                onStrategySelect={id => openChartStrategy(slot.id, id)}
                onEditCustomScript={(id) => {
                  const instance=slot.customIndicators?.find(v=>v.scriptId===id) ?? slot.customStrategies?.find(v=>v.scriptId===id);
                  if(instance?.publication){const ref=instance.publication;requestJson<{publication:PublicationDetail}>('/api/publications/'+ref.id+'?version='+ref.version).then(({publication})=>{if(publication.source===undefined){window.location.assign('/scripts/'+ref.id);return;}setPublishedView({publication,viewerId:user?.id??null});setEditingCustomScriptId(null);setCustomScriptOpen(true);}).catch(e=>notify(e.message));return;}
                  setPublishedView(null);
                  setEditingCustomScriptId(id);
                  setCustomScriptOpen(true);
                }}
              />
            ))}
          </div>
          {replay && (
            <ReplayToolbar
              playing={playing}
              selecting={replaySelecting}
              busy={replayBusy}
              atEnd={replayIndex >= replayCandles.length - 1}
              speed={replaySpeed}
              interval={w.interval}
              provider={providerId}
              index={replayIndex}
              count={replayCandles.length}
              time={replayCandles[replayIndex]?.time ?? null}
              timezone={w.timezone ?? "UTC"}
              onSelectBar={() => {
                setPlaying(false);
                chart.current?.cancelDrawing();
                setTool("cursor");
                setSelected(null);
                setReplaySelecting((value) => !value);
              }}
              onPlay={() => setPlaying((value) => !value)}
              onStep={() => {
                setPlaying(false);
                setReplayIndex((index) =>
                  Math.min(replayCandles.length - 1, index + 1),
                );
              }}
              onSpeed={setReplaySpeed}
              onInterval={(interval) => patch({ interval })}
              onPosition={seekReplay}
              onSelectDate={() => {
                setPlaying(false);
                setReplaySelecting(false);
                setDialog("replay-date");
              }}
              allowedIntervals={intervalChoices(w.interval, customIntervals, favoriteIntervals, providerId)
                .filter((choice) =>
                  availableInterval(choice.value),
                )
                .map((choice) => choice.value)}
              onExit={exitReplay}
            />
          )}
          <div className="range-toolbar">
            <div className="range-buttons">
              {[
                { label: "1D", days: 1 },
                { label: "5D", days: 5 },
                { label: "1M", days: 30 },
                { label: "3M", days: 90 },
                { label: "6M", days: 180 },
                {
                  label: "YTD",
                  days: Math.max(
                    1,
                    (new Date(
                      (candles.at(-1)?.time ?? Date.now() / 1000) * 1000,
                    ).getTime() -
                      Date.UTC(
                        new Date(
                          (candles.at(-1)?.time ?? Date.now() / 1000) * 1000,
                        ).getUTCFullYear(),
                        0,
                        1,
                      )) /
                      86400000,
                  ),
                },
                { label: "1Y", days: 365 },
                { label: "5Y", days: 1825 },
                { label: "All", days: null },
              ].map((r) => (
                <button key={r.label} onClick={() => setRange(r.days)}>
                  {r.label}
                </button>
              ))}
            </div>
            <IconButton
              icon={CalendarDays}
              label="Go to date"
              onClick={() => setDialog("go-to-date")}
            />
            <span className="range-time">
              {clock} {w.timezone === "Asia/Kolkata" ? "UTC+5:30" : "UTC"}{" "}
              <span className="session-label">ETH</span>
            </span>
            <button
              className="scale-button"
              aria-label="Toggle price autoscale"
              aria-pressed={autoScale}
              onClick={() => {
                chart.current?.autoScale(!autoScale);
                setAutoScale((value) => !value);
              }}
            >
              Auto
            </button>
            <IconButton
              icon={Expand}
              label="Toggle fullscreen workspace"
              onClick={() => {
                const action = document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement.requestFullscreen();
                void action.catch(() =>
                  notify("Fullscreen is not supported in this browser."),
                );
              }}
            />
          </div>
          <nav className="trading-workspace-bar" aria-label="Trading tools">
            <button aria-label="Trading panel" aria-expanded={panelOpen && (panel === 'paper' || panel === 'tester')} onClick={() => openPanel('paper')}><Wallet size={15} />Trading panel</button>
            <div role="tablist" aria-label="Trading workspace">
              {([{ id: 'paper', label: 'Paper Trading' }, { id: 'tester', label: 'Strategy Tester' }] as const).map((item, index, tabs) => <button role="tab" key={item.id} aria-selected={panelOpen && panel === item.id} aria-controls={'panel-' + item.id} onClick={() => { if (!user && item.id === 'paper') { requireAccount(); return; } if(item.id === "paper") recordFeatureEvent("start_paper_trading"); setPanel(item.id); setPanelOpen(true); setCustomScriptOpen(false); }} onKeyDown={event => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[(index + 1) % tabs.length]?.focus(); }
              }}>{item.label}</button>)}
            </div>
          </nav>
          {panelOpen && (
            <section
              className={`bottom-panel panel-${panel} ${(panel === "paper" || panel === "tester") && paperMaximized ? "paper-panel-maximized" : ""}`}
              role="region"
              aria-label={WORKSPACE_PANELS.find(item => item.id === panel)?.label}
              data-testid="workspace-panel"
              id={`panel-${panel}`}
            >
              {panel !== "paper" && panel !== 'tester' && <header className="workspace-panel-header">
                <strong>{WORKSPACE_PANELS.find(item => item.id === panel)?.label}</strong>
                <IconButton icon={ChevronDown} label="Close workspace panel" onClick={() => setPanelOpen(false)} />
              </header>}
              {panel === "screener" && (
                <LiveScreener selected={w.symbol} onSelect={selectSymbol} />
              )}
              {panel === "paper" && (
                <PaperTrading
                  account={displayedPaperAccount}
                  quotes={paperQuotes}
                  executionTime={paperExecutionTime}
                  symbol={w.symbol}
                  mode={w.mode}
                  disabled={paperDisabled}
                  onChange={updatePaperAccount}
                  notify={notify}
                  onSelect={selectSymbol}
                  onCollapse={() => { setPanelOpen(false); setPaperMaximized(false); }}
                  maximized={paperMaximized}
                  onMaximize={() => setPaperMaximized(value => !value)}
                  onTrade={(symbol, orderSide, quantity) => {
                    selectSymbol(symbol);
                    setPaperTicket({ side: orderSide, quantity });
                    setSide("trade");
                    setSidebar(true);
                    setMobileSidebar(true);
                    setSidebarWidth(324);
                    setPanelOpen(false);
                    setPaperMaximized(false);
                  }}
                />
              )}
              {panel === 'tester' && <BacktestPanel strategyRuntime={strategyRuntime} chartId={selectedChart.id} layoutId={w.selectedLayoutId ?? undefined} replay={replay} key={selectedChart.id + ':' + w.symbol + ':' + w.interval} symbol={w.symbol} interval={w.interval} candles={replay ? replayCandles.slice(0, replayIndex + 1) : candles} strategies={selectedChart.customStrategies ?? []} locked={!!w.indicatorsLocked} request={backtestRequest?.chartId === selectedChart.id ? backtestRequest : undefined} onUpdate={updateChartStrategy} onRemove={id => patch({ customStrategies: (w.customStrategies ?? []).filter(strategy => strategy.id !== id) })} onAdd={() => { setIndicatorCategory('strategies'); setDialog('indicators'); }} onEditor={() => { setPublishedView(null); setEditingCustomScriptId(null); setCustomScriptOpen(true); }} onAddExample={() => { try { const saved = (w.customScripts ?? []).find(script => script.source === DEFAULT_STRATEGY_SOURCE); attachStrategy(saved ?? { id: randomId(), name: 'EMA crossover', source: DEFAULT_STRATEGY_SOURCE }); } catch (cause) { notify(cause instanceof Error ? cause.message : 'Could not add strategy.'); } }} historyLoading={market.historyLoading} historyError={market.historyError} onOlder={market.loadOlder} onClose={() => { setPanelOpen(false); setPaperMaximized(false); }} maximized={paperMaximized} onMaximize={() => setPaperMaximized(value => !value)} />}
              {panel === "alerts" && (
                <AlertList
                  alerts={alerts.alerts}
                  events={alerts.events}
                  workerHealthy={workerHealthy}
                  workerError={alerts.worker.error ?? alerts.error}
                  onDelete={deleteAlert}
                  onCreate={() => setDialog("alert")}
                />
              )}
              {panel === "notes" && (
                <div className="notes-panel">
                  <div>
                    <StickyNote size={18} />
                    <strong>Your trading journal</strong>
                    <span>Private to your account · automatically saved</span>
                  </div>
                  <textarea
                    aria-label="Trading notes"
                    placeholder="What’s your thesis? Record your setup, risk level and lessons learned…"
                    maxLength={20000}
                    value={w.notes}
                    onChange={(e) => patch({ notes: e.target.value })}
                  />
                </div>
              )}
            </section>
          )}
        </section>

        <aside
          className={`right-sidebar ${mobileSidebar ? "mobile-open" : ""} ${side === "trade" ? "trade-sidebar" : ""}`}
          aria-label={
            side === "watchlist"
              ? "Watchlist and symbol details"
              : side === "trade" ? "Trade order ticket" : side === "market" ? "Market data" : "Price alerts"
          }
        >
          <div
            className="sidebar-resize-handle"
            role="separator"
            aria-label="Resize watchlist panel"
            aria-orientation="vertical"
            tabIndex={0}
            aria-valuemin={240}
            aria-valuemax={520}
            aria-valuenow={sidebarWidth ?? 304}
            onPointerDown={(event) => {
              sidebarResize.current = {
                startX: event.clientX,
                width:
                  event.currentTarget.parentElement!.getBoundingClientRect()
                    .width,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
              event.preventDefault();
            }}
            onPointerMove={(event) => {
              if (sidebarResize.current)
                setSidebarWidth(
                  Math.min(
                    520,
                    Math.max(
                      240,
                      sidebarResize.current.width +
                        sidebarResize.current.startX -
                        event.clientX,
                    ),
                  ),
                );
            }}
            onPointerUp={(event) => {
              sidebarResize.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={() => {
              sidebarResize.current = null;
            }}
            onDoubleClick={() => setSidebarWidth(null)}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                setSidebarWidth((width) =>
                  Math.min(
                    520,
                    Math.max(
                      240,
                      (width ?? 304) + (event.key === "ArrowLeft" ? 16 : -16),
                    ),
                  ),
                );
              }
              if (event.key === "Home") setSidebarWidth(null);
            }}
          />
          <div className="mobile-sidebar-header">
            <strong>{side === "watchlist" ? "Watchlist" : "Alerts"}</strong>
            <IconButton
              icon={X}
              label="Close watchlist panel"
              onClick={() => setMobileSidebar(false)}
            />
          </div>
          {side === "watchlist" ? (
            <>
              <Watchlist
                watchlistId={namedWatchlists.active.id}
                watchlistSelector={<WatchlistSwitcher lists={namedWatchlists.lists} activeId={namedWatchlists.active.id} onSelect={id=>patch(selectWatchlist(w,id))} onCreate={name=>patch(createWatchlist(w,name))} onRename={name=>patch(renameWatchlist(w,name))} onDelete={()=>patch(deleteWatchlist(w))}/>}
                symbols={w.watchlist}
                quotes={quotes}
                mode={w.mode}
                selected={w.symbol}
                onSelect={selectSymbol}
                reference={!!w.referenceStyle}
                onAdd={() => setDialog("add-symbol")}
                onRemove={(symbol) =>
                  patch({ watchlist: w.watchlist.filter((s) => s !== symbol) })
                }
                onReorder={(watchlist) => patch({ watchlist })}
              />
              <SymbolDetails
                symbol={w.symbol}
                quote={quote}
                candles={market.data?.candles}
                mode={w.mode}
                onLayouts={() => setDialog("layouts")}
                onNotes={() => openPanel("notes")}
                onSettings={() => setDialog("settings")}
              />
            </>
          ) : side === "market" ? (
            <>
              <div className="watchlist-heading">
                <strong>Market data</strong>
                <IconButton
                  icon={X}
                  label="Return to watchlist"
                  onClick={() => setSide("watchlist")}
                />
              </div>
              <MarketIntelligence symbol={w.symbol} onSelect={selectSymbol} />
            </>
          ) : side === "trade" ? (
            <>
              {paperTicket && user ? <PaperOrderTicket
                key={w.symbol + ":" + w.mode + ":" + paperTicket.side + ":" + paperTicket.quantity}
                account={displayedPaperAccount}
                quotes={paperQuotes}
                executionTime={paperExecutionTime}
                symbol={w.symbol}
                mode={w.mode}
                disabled={paperDisabled}
                onChange={updatePaperAccount}
                notify={notify}
                orderSide={paperTicket.side}
                initialQuantity={paperTicket.quantity}
                onClose={() => { setPaperTicket(null); setSide("watchlist"); setSidebarWidth(null); setMobileSidebar(false); setPanel("paper"); setPanelOpen(true); }}
              /> :
              <ExchangeTrading
                key={w.symbol + (orderDraft?.id ?? "normal")}
                symbol={w.symbol}
                initialOrder={orderDraft}
                quote={quote}
                notify={notify}
                orderSide={tradeOrderSide}
                onClose={() => { setOrderDraft(undefined); setSide("watchlist"); setSidebarWidth(null); setMobileSidebar(false); }}
              />}
            </>
          ) : (
            <>
              <div className="watchlist-heading">
                <strong>Price alerts</strong>
                <IconButton
                  icon={X}
                  label="Return to watchlist"
                  onClick={() => setSide("watchlist")}
                />
              </div>
              <AlertList
                compactView
                alerts={alerts.alerts}
                events={alerts.events}
                workerHealthy={workerHealthy}
                workerError={alerts.worker.error ?? alerts.error}
                onDelete={deleteAlert}
                onCreate={() => setDialog("alert")}
              />
            </>
          )}
          <div className="sidebar-bottom">
            <ShieldCheck size={14} />
            <span>
              {user
                ? "Private workspace · paper trading only"
                : "Guest charts · sign in to save"}
            </span>
          </div>
        </aside>
        <nav className="right-rail" aria-label="Sidebar panels">
          <IconButton
            icon={WatchlistIcon}
            label="Watchlist"
            active={side === "watchlist" && sidebarOpen}
            onClick={() => {
              if (side === 'watchlist' && sidebarOpen) { showSidebar(); return; }
              setSide("watchlist");
              setSidebar(true);
              setMobileSidebar(window.innerWidth < 900);
            }}
          />
          <div className="alert-rail-button">
            <IconButton
              icon={AlarmClock}
              label="Price alerts"
              active={side === "alerts" && sidebar}
              onClick={openAlerts}
            />
            {unread > 0 && <span>{unread}</span>}
          </div>
          <IconButton
            icon={LayersIcon}
            label="Object tree and drawing manager"
            onClick={() => setDialog("drawing-manager")}
          />
          <div className="rail-middle-gap" />
          <IconButton
            icon={StarPanelIcon}
            label="Indicators and analysis"
            onClick={() => { setIndicatorCategory('all'); setDialog("indicators"); }}
          />
          <IconButton
            icon={TargetPanelIcon}
            label="Create an alert"
            onClick={() => (user ? setDialog("alert") : requireAccount())}
          />
          <IconButton
            icon={MountainClockIcon}
            label="Select trend-line drawing"
            onClick={() => {
              chart.current?.cancelDrawing();
              setTool("trend");
              setSelected(null);
              patch({ drawingsHidden: false });
            }}
          />
          <IconButton
            icon={MountainPanelIcon}
            label="Open crypto screener"
            onClick={() => {
              setPanel("screener");
              setPanelOpen(true);
            }}
          />
          <IconButton
            icon={CalendarPanelIcon}
            label="Go to date"
            onClick={() => setDialog("go-to-date")}
          />
          <IconButton
            icon={Rss}
            label="Open market data"
            active={side === "market" && sidebar}
            onClick={() => {
              setSide("market");
              setSidebar(true);
              setMobileSidebar(true);
            }}
          />
          <IconButton
            icon={ShoppingCart}
            label="Open trade ticket"
            active={side === "trade" && sidebar}
            onClick={() => {
              setPaperTicket(null);
              setOrderDraft(undefined); setTradeOrderSide("buy");
              setSide("trade");
              setSidebar(true);
              setMobileSidebar(true);
              setSidebarWidth(324);
              setPanelOpen(false);
            }}
          />
          <div className="rail-spacer" />
          <IconButton
            icon={Bell}
            label="Alert notifications"
            onClick={openAlerts}
          />
          <IconButton
            icon={MessageSquare}
            label="Open trading notes"
            onClick={() => openPanel("notes")}
          />
          <IconButton
            icon={AppsPanelIcon}
            label="Workspace menu"
            onClick={() => setDialog("menu")}
          />
          <IconButton
            icon={UserRound}
            label="Your account"
            onClick={() => (user ? setDialog("account") : requireAccount())}
          />
          <ChartSiteInfo onDataAttribution={() => setDialog("help")} />
        </nav>
      </div>

      <footer className="statusbar">
        <span className="connection-status">
          {market.error ? <WifiOff size={13} /> : <Wifi size={13} />}
          <span>
            {market.loading
              ? "Connecting…"
              : w.mode === "demo"
                ? "Sample data"
                : market.error
                  ? `${liveProvider} feed unavailable`
                  : `${liveProvider} · ${market.streamStatus}`}
          </span>
        </span>
        <div className="statusbar-right">
          <span className="feed-switch">Data · {liveProvider}</span>
          <a className="version" href="/home" aria-label="About FirstChartView">FirstChartView 0.1</a>
        </div>
      </footer>

      {restoreError && <div className="toast workspace-restore-status" role="status"><span>{restoreError}</span><button aria-label="Retry workspace restore" onClick={() => setRestoreRevision(value => value + 1)}>Retry</button></div>}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          <span>{toast}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {(dialog === "symbol" || dialog === "add-symbol") && (
        <SymbolDialog
          initialCategory={marketSearchEntry === 'options' ? 'Options' : marketSearchEntry === 'forex' ? 'Forex' : 'All'}
          initialQuery={
            marketSearchEntry === 'options' ? 'BTC' : marketSearchEntry === 'forex' ? '' : dialog === "symbol" && item.market
              ? item.market.assetClass === 'equity' || item.market.type==='option' ? item.market.base : item.market.base + item.market.quote
              : ""
          }
          adding={dialog === "add-symbol"}
          watchlist={w.watchlist}
          onAddAll={() =>
            patch({
              watchlist: [
                ...new Set([
                  ...w.watchlist,
                  ...ALL_SYMBOLS.filter(supportsLiveData),
                ]),
              ].slice(0, 32),
            })
          }
          onClose={() => { setDialog(null); setMarketSearchEntry(null); }}
          onSelect={(symbol) =>
            dialog === "add-symbol"
              ? patch({
                  watchlist: w.watchlist.includes(symbol)
                    ? w.watchlist
                    : [...w.watchlist, symbol],
                })
              : selectSymbol(symbol)
          }
        />
      )}
      {customScriptOpen && (
        <PineEditor
          document={editingCustomScriptId ? (w.customScripts ?? []).find(script => script.id === editingCustomScriptId) ?? null : null}
          onSave={document => {
            const current = useWorkspace.getState().workspace;
            patch({ customScripts: parseCustomScriptDocuments([document, ...(current.customScripts ?? []).filter(item => item.id !== document.id)]) });
          }}
          onApply={async (source, name, inputs) => {
            const initial = useWorkspace.getState().workspace;
            if ((initial.customIndicators ?? []).length >= MAX_CUSTOM_SCRIPT_INSTANCES) { notify(`Add up to ${MAX_CUSTOM_SCRIPT_INSTANCES} CustomScript indicators per chart.`); return; }
            const chartId = layoutFromWorkspace(initial).activeChartId;
            try {
              await runCustomScript(source, visible, initial.symbol, initial.interval, inputs);
            } catch (cause) {
              notify(cause instanceof Error ? cause.message : 'Could not run script.');
              return;
            }
            const current = useWorkspace.getState().workspace;
            if (layoutFromWorkspace(current).activeChartId !== chartId || current.symbol !== initial.symbol) { notify('Chart changed during compilation. Try again.'); return; }
            const document = { id: randomId(), name, source, updatedAt: Date.now() };
            patch({
              customScripts: parseCustomScriptDocuments([document, ...(current.customScripts ?? []).filter(item => item.name !== document.name || item.source !== document.source)]),
              customIndicators: parseCustomScriptInstances([...(current.customIndicators ?? []), { id: randomId(), scriptId: document.id, name: document.name, source: document.source, inputs }]),
            });
            notify(`Added ${name} to the chart.`);
          }}
          onClose={() => { setCustomScriptOpen(false); setEditingCustomScriptId(null); }}
        />
      )}
      {dialog === "indicators" && (
        <IndicatorDialog
          initialCategory={indicatorCategory}
          selectedStrategySources={(w.customStrategies ?? []).map(strategy => strategy.source)}
          onAddStrategy={addLibraryStrategy}
          onViewStrategy={document => { setDialog(null); setPublishedView(null); setEditingCustomScriptId(null); setCustomScriptOpen(true); requestAnimationFrame(() => setEditingCustomScriptId(document.id)); }}
          onNewScript={() => { setDialog(null); setPublishedView(null); setEditingCustomScriptId(null); setCustomScriptOpen(true); }}
          selected={w.indicators}
          showVolume={w.showVolume}
          onToggleVolume={() => patch({ showVolume: !w.showVolume })}
          settings={w.indicatorSettings}
          onSettings={(indicatorSettings) => patch({ indicatorSettings })}
          indicatorStyles={w.indicatorStyles}
          onIndicatorStyles={(styles) => patch({ indicatorStyles: { ...w.indicatorStyles, ...styles } })}
          locked={!!w.indicatorsLocked}
          onToggle={toggleIndicator}
          customScripts={[...(w.customScripts ?? []), ...pineBuiltins.filter(builtin => !(w.customScripts ?? []).some(saved => saved.name === builtin.name))]}
          selectedCustomScript={(w.customIndicators ?? []).map(
            (instance) => instance.scriptId,
          )}
          onToggleCustomScript={async (script) => {
            const initial = useWorkspace.getState().workspace;
            if (
              (initial.customIndicators ?? []).some(
                (instance) => instance.scriptId === script.id,
              )
            ) {
              patch({
                customIndicators: initial.customIndicators!.filter(
                  (instance) => instance.scriptId !== script.id,
                ),
              });
              return;
            }
            if ((initial.customIndicators ?? []).length >= MAX_CUSTOM_SCRIPT_INSTANCES)
              throw new Error(`Add up to ${MAX_CUSTOM_SCRIPT_INSTANCES} CustomScript indicators per chart.`);
            const chartId = layoutFromWorkspace(initial).activeChartId;
            await runCustomScript(script.source, visible, w.symbol, w.interval);
            const current = useWorkspace.getState().workspace;
            if (
              layoutFromWorkspace(current).activeChartId !== chartId ||
              current.symbol !== initial.symbol ||
              current.interval !== initial.interval
            )
              throw new Error("Chart changed during compilation. Try again.");
            const next = parseCustomScriptInstances([
                ...(current.customIndicators ?? []),
                {
                  id: randomId(),
                  scriptId: script.id,
                  name: script.name,
                  source: script.source,
                  inputs: {},
                },
              ]);
            patch({ customIndicators: next });
            if (!(current.customIndicators ?? []).some(instance => instance.scriptId === script.id) && next.some(instance => instance.scriptId === script.id)) {
              recordFeatureEvent('indicator_added', { indicator_type: 'customScript' });
            }
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "alert" && (
        <AlertDialog
          symbol={contextAlert?.symbol ?? w.symbol}
          price={contextAlert?.price ?? quote?.price ?? last?.close ?? item.base}
          mode={w.mode}
          onClose={() => { setContextAlert(null); setDialog(null); }}
          onCreated={() => {
            void alerts.refresh();
            notify(
              "Price alert created. Check worker status in the alert log.",
            );
          }}
        />
      )}
      {dialog === "settings" && (
        <SettingsDialog
          workspace={w}
          patch={patch}
          tickCharts={tickCharts}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "quick-settings" && (
        <QuickSettingsDialog
          workspace={w}
          patch={patch}
          onClose={() => setDialog(null)}
          onFullSettings={() => setDialog("settings")}
          onReset={() => chart.current?.fit()}
        />
      )}
      {dialog === "go-to-date" && (
        <GoToDateDialog
          candles={visible}
          timezone={w.timezone}
          onNavigate={navigateToDate}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "custom-interval" && (
        <CustomIntervalDialog
          onAdd={(interval) => {
            if (!availableInterval(interval))
              throw new Error(
                "This exchange cannot supply a smaller interval to build these bars.",
              );
            const next = [...new Set([...customIntervals, interval])];
            if (next.length > 30)
              throw new Error("Maximum 30 custom intervals.");
            setCustomIntervals(next);
            try {
              localStorage.setItem(
                "firstchartview-custom-intervals-v1",
                JSON.stringify(next),
              );
            } catch {
              /* The current interval still works without browser storage. */
            }
            patch({ interval });
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'change-interval' && <ChangeIntervalDialog initialValue={intervalSeed} onChange={changeInterval} onClose={() => setDialog(null)} secondsProvider={isSecondsInterval(w.interval, providerId)} />}
      {dialog === 'chart-table' && tableContext && <ChartDataDialog context={tableContext} timezone={w.timezone ?? 'UTC'} onClose={() => setDialog(null)} />}
      {dialog === 'chart-template' && <ChartTemplateDialog onSave={saveChartTemplate} onClose={() => setDialog(null)} />}
      {chartContext && <ChartContextMenu context={chartContext} indicatorCount={selectedChart.indicators.length + (selectedChart.customIndicators?.length ?? 0) + (selectedChart.customStrategies?.length ?? 0) + (selectedChart.showVolume ? 1 : 0)} indicatorsLocked={!!w.indicatorsLocked} drawingsLocked={!!w.drawingsLocked} cursorLocked={cursorLocks[chartContext.chartId]?.symbol === chartContext.symbol} templates={chartTemplates} onAction={contextAction} onClose={() => setChartContext(null)} />}
      {dialog === "replay-date" && (
        <GoToDateDialog
          candles={replayCandles}
          timezone={w.timezone}
          onNavigate={(time) => {
            if (
              !replayCandles.length ||
              time < replayCandles[0].time ||
              time > replayCandles.at(-1)!.time
            )
              return false;
            const index = replayCandles.findLastIndex(
              (candle) => candle.time <= time,
            );
            if (index < 0) return false;
            seekReplay(index);
            return true;
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "help" && <HelpDialog onClose={() => setDialog(null)} />}
      {dialog === "account" && user && (
        <AccountDialog
          user={user}
          onLogout={onLogout}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "drawing-settings" && selectedDrawing && (
        <DrawingSettings
          key={selectedDrawing.id}
          drawing={selectedDrawing}
          globallyLocked={!!w.drawingsLocked}
          onApply={(drawing) =>
            setDrawings(
              w.drawings.map((d) => (d.id === drawing.id ? drawing : d)),
            )
          }
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "drawing-help" && (
        <Modal
          title={DRAWING_SPECS[helpTool].name}
          onClose={() => setDialog(null)}
        >
          <div className="form-body">
            <p>{DRAWING_SPECS[helpTool].hint}.</p>
            <p className="muted">
              Select a completed drawing to move it or edit its handles.
              Double-click for styling and UTC coordinates. Escape cancels an
              unfinished drawing; Enter finishes paths.
            </p>
            <a href="/docs">Read the FirstChartView documentation ↗</a>
            <button
              className="primary-button"
              onClick={() => {
                setDialog(null);
                setTool(helpTool);
              }}
            >
              Use this tool
            </button>
          </div>
        </Modal>
      )}
      {dialog === "drawing-manager" && (
        <DrawingManager
          drawings={w.drawings}
          symbol={w.symbol}
          locked={!!w.drawingsLocked}
          authenticated={!!user}
          onChange={setDrawings}
          onSelect={(drawing) => {
            focusDrawingId.current =
              drawing.symbol === w.symbol ? null : drawing.id;
            selectSymbol(drawing.symbol);
            setSelected(drawing.id);
            setTool("cursor");
            if (drawing.symbol === w.symbol)
              chart.current?.focusDrawing(drawing);
          }}
          onEdit={(id) => {
            setSelected(id);
            setDialog("drawing-settings");
          }}
          onSave={async () => {
            await requestJson("/api/workspace", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(w),
            });
            notify("Drawings saved to your account.");
          }}
          onSignIn={requireAccount}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "limits" && (
        <Modal title="Local workspace limits" onClose={() => setDialog(null)}>
          <div className="form-body">
            <h3>All implemented features are available locally</h3>
            <p>
              No paid subscriptions are configured for this workspace.
            </p>
            <p className="muted">
              Up to 20 saved layouts and 100 alerts per account. Real brokerage,
              commercial market-data subscriptions and billing remain
              unconfigured.
            </p>
            <button className="primary-button" onClick={() => setDialog(null)}>
              Back to chart
            </button>
          </div>
        </Modal>
      )}
      {dialog === "data" && (
        <MarketDataDialog
          symbol={w.symbol}
          interval={w.interval}
          market={market}
          mode={w.mode}
          status={market.streamStatus}
          error={market.streamError ?? market.error}
          onSelectSource={selectSymbol}
          onForexSearch={() => { setMarketSearchEntry('forex'); setDialog("symbol"); }}
          onSymbolSearch={() => setDialog("symbol")}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "menu" && (
        <Modal title="Workspace menu" onClose={() => setDialog(null)}>
          <div className="form-body workspace-menu">
            <button
              onClick={() => (user ? setDialog("account") : requireAccount())}
            >
              {user ? "Your account" : "Sign in / create account"}
            </button>
            <button onClick={() => setDialog("layouts")}>Chart layouts</button>
            <div className="workspace-menu-tools" aria-label="Chart tools">
              {WORKSPACE_PANELS.map(item => <button key={item.id} onClick={() => {
                setDialog(null);
                setPaperMaximized(false);
                openPanel(item.id);
              }}><item.icon size={17} />{item.label}</button>)}
            </div>
            <button
              onClick={() => {
                showSidebar();
                setDialog(null);
              }}
            >
              Toggle watchlist panel
            </button>
            <button onClick={() => setDialog("settings")}>
              Chart settings
            </button>
            <button onClick={() => setDialog("help")}>
              Help and keyboard shortcuts
            </button>
            <button onClick={() => setDialog("data")}>
              Market data · {liveProvider}
            </button>
          </div>
        </Modal>
      )}
      {dialog === "layouts" && (
        <LayoutDialog
          config={config}
          workspace={w}
          records={layouts}
          selectedId={w.selectedLayoutId ?? null}
          authenticated={!!user}
          onSignIn={requireAccount}
          onArrangement={arrange}
          onLinkTimeframes={linkTimeframes}
          onLinkCrosshair={(syncCrosshair) =>
            patch({ multiChart: { ...config, syncCrosshair } })
          }
          onLoad={(layout) => {
            patch(applySavedLayoutToWorkspace(w, layout));
            setTool("cursor");
            setSelected(null);
          }}
          onSaved={(layout) => {
            setLayouts((list) => {
              const next = [layout, ...list.filter((l) => l.id !== layout.id)];
              writeLocalSavedLayouts(next);
              return next;
            });
            patch({ selectedLayoutId: layout.id });
            notify(`Layout “${layout.name}” saved.`);
          }}
          onDeleted={(id) => {
            setLayouts((list) => {
              const next = list.filter((l) => l.id !== id);
              writeLocalSavedLayouts(next);
              return next;
            });
            if (w.selectedLayoutId === id) patch({ selectedLayoutId: null });
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <div className="sr-only">
        <table>
          <caption>
            {w.symbol} chart data, latest 30 candles.{" "}
            {w.mode === "demo"
              ? "Synthetic sample data."
              : `${liveProvider} public data.`}
          </caption>
          <thead>
            <tr>
              <th>Time UTC</th>
              <th>Open</th>
              <th>High</th>
              <th>Low</th>
              <th>Close</th>
              <th>Volume</th>
            </tr>
          </thead>
          <tbody>
            {visible.slice(-30).map((c) => (
              <tr key={c.time}>
                <td>{new Date(c.time * 1000).toISOString()}</td>
                <td>{c.open}</td>
                <td>{c.high}</td>
                <td>{c.low}</td>
                <td>{c.close}</td>
                <td>{c.volume}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
