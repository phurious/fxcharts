'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clientAccountKey, requestJson } from './client-request';
import { instrument, isSupportedSymbol, registerMarket, supportsLiveData } from './instruments';
import { mergeCandles, type HistoryPage } from './history';
import { createHistoryPager } from './history-pager';
import { parseMarketKey, marketExpired } from './markets';
import { liveStreamClient, type LiveStreamEvent } from './live-stream-client';
import { applyStreamUpdate, mergeMarketSnapshot, streamUpdateKey, type MarketSnapshot, type StreamStatus, type StreamUpdate } from './market-stream';
import type { FeedMode, Interval, Quote } from './types';
import { cachedMarketSnapshot as cachedSnapshot, saveMarketSnapshot as saveSnapshot, requestMarketSnapshot, prefetchMarketSnapshots,invalidateMarketSnapshot } from './market-snapshot-cache';
import { browserCryptoEnabled, browserCryptoMarket, browserCryptoHistory } from './browser-crypto-data';
import { browserExchangeAvailable, browserExchangeHistory } from './browser-exchange-client';

// Warm chart history and broker quotes are scoped to the signed-in account.
// History comes directly from providers; credentials never enter browser caches.
const EMPTY_QUOTES: Quote[] = [];

export interface UseMarket {
  data: MarketSnapshot | null;
  quote?: Quote;
  quoteFetchedAt?: number;
  error: string | null;
  loading: boolean;
  historyLoading: boolean;
  historyError: string | null;
  loadOlder: (before?: number, replenish?: boolean) => Promise<HistoryPage | null>;
  streamStatus: StreamStatus;
  streamTransport: string;
  streamError: string | null;
  provider?: string;
  refresh: () => void;
}

export function usePrefetchMarketHistory(symbols:string[],interval:Interval,mode:FeedMode,selected:string,enabled:boolean){
  const scope=clientAccountKey(),key=[...new Set(symbols)].slice(0,32).sort().join(',');
  useEffect(()=>{if(!enabled||mode!=='live'||!key)return;return prefetchMarketSnapshots(scope,key.split(','),interval,mode,selected);},[scope,key,interval,mode,enabled,selected]);
}

/** The subscription list depends only on watchlist/holdings and feed mode,
 * not symbol selection, timeframe, pane activation or chart style. */
export function useWatchlistQuotes(symbols: string[], mode: FeedMode, baseline: Quote[] = EMPTY_QUOTES, enabled = true) {
  const key = [...new Set(symbols.filter(isSupportedSymbol))].slice(0,32).sort().join(',');
  const [version, setVersion] = useState(0),[brokerRevision,setBrokerRevision]=useState(0);
  useEffect(()=>{const changed=()=>setBrokerRevision(value=>value+1);window.addEventListener('firstchartview-brokers-changed',changed);return()=>window.removeEventListener('firstchartview-brokers-changed',changed);},[]);
  useEffect(() => {
    if (!enabled || mode !== 'live' || !key) return;
    const stream = liveStreamClient();
    const removers = key.split(',').map(symbol => stream.subscribe(symbol, null, event => { if (event.type === 'update'||event.type==='quote-snapshot') setVersion(v => v + 1); }));
    return () => removers.forEach(remove => remove());
  }, [key, mode, enabled, brokerRevision]);
  return useMemo(() => enabled && mode === 'live' ? liveStreamClient().mergeQuotes(baseline) : baseline, [baseline, key, mode, version, enabled]);
}

export function useMarket(symbol: string, interval: Interval, mode: FeedMode, enabled = true, watched: string[] = []): UseMarket {
  const scope = clientAccountKey(), key = `${scope}|${symbol}:${interval}:${mode}`;
  const [state, setState] = useState<{ key: string; data: MarketSnapshot | null }>({ key: '', data: null });
  const [errorState, setErrorState] = useState<{key:string;error:string|null}>({key:'',error:null}), [loading, setLoading] = useState(true), [revision, setRevision] = useState(0);
  const setError = (error: string | null) => setErrorState({key,error});
  const [streamState, setStreamState] = useState<{ key: string; status: StreamStatus; error: string | null }>({ key: '', status: 'connecting', error: null });
  const [, setQuoteVersion] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false), [historyError, setHistoryError] = useState<string | null>(null);
  useEffect(()=>{const changed=()=>{liveStreamClient().dispose();setRevision(value=>value+1);};window.addEventListener('firstchartview-brokers-changed',changed);return()=>window.removeEventListener('firstchartview-brokers-changed',changed);},[]);
  const historyLoader = useRef<((before?: number, replenish?: boolean) => Promise<HistoryPage | null>) | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController(), stream = liveStreamClient();
    let current = cachedSnapshot(key), busy = false, backfillPending = false, freshBackfill = false;
    let historyWarmed = false, lastRecovery = 0;
    let historyWarmTimer: ReturnType<typeof setTimeout> | undefined;
    let quoteStatus: StreamStatus = 'connecting', candleStatus: StreamStatus = 'connecting', quoteError: string | undefined, candleError: string | undefined;
    const journal = new Map<string, StreamUpdate>(), subscriptionStartedAt=Date.now();
    let sessionState:MarketSnapshot['marketState'];
    setLoading(true); setError(null); setHistoryLoading(false); setHistoryError(null);
    function publish(value: MarketSnapshot) {
      if(sessionState)value={...value,marketState:sessionState};
      if (value.market) registerMarket(value.market);
      current = value; saveSnapshot(key, value); setState({ key, data: value });
    }
    if (current) publish(current);
    function updateStatus() {
      const status: StreamStatus = quoteStatus === 'expired' || candleStatus === 'expired' ? 'expired' : quoteStatus === 'offline' || candleStatus === 'offline' ? 'offline' : candleStatus === 'live' ? 'live' : quoteStatus === 'live' || quoteStatus === 'live-quotes' ? 'live-quotes' : quoteStatus === 'reconnecting' || candleStatus === 'reconnecting' ? 'reconnecting' : quoteStatus === 'polling' && candleStatus === 'polling' ? 'polling' : 'connecting';
      setStreamState(previous => previous.key === key && previous.status === status && previous.error === (quoteError ?? candleError ?? null) ? previous : { key, status, error: quoteError ?? candleError ?? null });
    }
    let snapshotCheckedAt = 0;
    const load = async (fresh = false) => {
      if (controller.signal.aborted) return;
      if (document.visibilityState === 'hidden') return;
      if (!fresh && current && snapshotCheckedAt && marketExpired(current.market)) return;
      if (!fresh && mode === 'live' && (browserCryptoMarket(symbol)||browserExchangeAvailable(symbol)) && current && stream.status(symbol,interval) === 'live' && Date.now()-current.fetchedAt < 45000 && Date.now()-snapshotCheckedAt < 300000) return;
      if (!fresh && current && stream.status(symbol,interval)==='live' && Date.now()-current.fetchedAt<75000) return;
      if (busy) { backfillPending = true; freshBackfill ||= fresh; return; }
      busy = true;
      const startedAt = Date.now();
      try {
        const result = await requestMarketSnapshot(scope,symbol,interval,mode,fresh);
        snapshotCheckedAt = Date.now();
        if (!controller.signal.aborted) {
          if (mode === 'live') stream.seedQuotes(result.quotes, startedAt);
          const merged = mergeMarketSnapshot({ ...result, candles: mergeCandles(current?.candles ?? [], result.candles) }, journal.values(), symbol, startedAt);
          publish(mode === 'live' ? { ...merged, quotes: stream.mergeQuotes(merged.quotes) } : merged); setError(null);
        }
      } catch (cause) { if (!controller.signal.aborted && (!current || !['live', 'live-quotes'].includes(quoteStatus) && candleStatus !== 'live')) setError(cause instanceof Error ? cause.message : 'Market feed unavailable'); }
      finally {
        busy = false;
        if (!controller.signal.aborted) {
          setLoading(false);
          if (mode === 'live' && current?.candles.length && !historyWarmed) {
            historyWarmed = true;
            // Let foreground selection/account restoration settle before
            // spending exchange capacity on a speculative older page.
            historyWarmTimer = setTimeout(() => { if (document.visibilityState === 'hidden') historyWarmed = false; else void historyPager.prefetch(); }, 250);
          }
          if (backfillPending) { const fresh = freshBackfill; backfillPending = false; freshBackfill = false; void load(fresh); }
        }
      }
    };
    const historyPager = createHistoryPager({
      cursor: () => current?.candles[0]?.time,
      fetch: async cursor => {
        if (browserCryptoEnabled() && browserCryptoMarket(symbol)) {
          try { return await browserCryptoHistory(symbol,interval,Math.floor(cursor),controller.signal); }
          catch (error) { if (controller.signal.aborted) throw error; }
        }
        if(!browserCryptoMarket(symbol)&&browserExchangeAvailable(symbol)) {
          try{return await browserExchangeHistory(symbol,interval,Math.floor(cursor),controller.signal);}catch(error){if(controller.signal.aborted||error instanceof Error&&error.name==='AbortError')throw error;}
        }
        return requestJson<HistoryPage>('/api/history?' + new URLSearchParams({ symbol, interval, before: String(Math.floor(cursor)) }), { signal: controller.signal });
      },
      publish: result => { if (current) publish({ ...current, candles: mergeCandles(result.candles, current.candles), history: result.info ?? current.history }); },
      loading: setHistoryLoading, error: setHistoryError,
    });
    historyLoader.current = (before, replenish) => mode === 'live' ? replenish ? historyPager.refill() : historyPager.load(before) : Promise.resolve(null);
    function onEvent(channel: 'quote' | 'candle', event: LiveStreamEvent) {
      if (controller.signal.aborted) return;
      if(event.type==='session'){sessionState=event.marketState;if(current)publish({...current,marketState:sessionState});return;}
      if (event.type === 'reconnected') { if(event.resetHistory){historyPager.dispose();controller.abort();invalidateMarketSnapshot(key);setState({key,data:null});setRevision(value=>value+1);return;}if (Date.now() - lastRecovery > 250) { lastRecovery = Date.now(); void load(true); } return; }
      if(event.type==='quote-snapshot'){setQuoteVersion(v=>v+1);if(current)publish({...current,quotes:stream.mergeQuotes(current.quotes),fetchedAt:Math.max(current.fetchedAt,event.fetchedAt)});return;}
      if (event.type === 'status') { if (channel === 'quote') { quoteStatus = event.status; quoteError = event.error; } else { candleStatus = event.status; candleError = event.error; } updateStatus(); return; }
      const update = event.update, id = streamUpdateKey(update), previous = journal.get(id);
      if (previous && update.eventTime < previous.eventTime) return;
      // A cached inactive candle is useful for an immediate preview, but must
      // not overwrite newer history returned after this selection starts.
      if(update.kind==='quote'||update.receivedAt>=subscriptionStartedAt)journal.set(id, update);
      if (channel === 'quote') { quoteStatus = 'live'; setQuoteVersion(v => v + 1); } else candleStatus = 'live';
      updateStatus();
      if (current) { publish(applyStreamUpdate(current, update, symbol)); setError(null); }
      if (journal.size > 2100) for (const [id, saved] of journal) if (saved.kind === 'candle' && saved.receivedAt < Date.now() - 45000) journal.delete(id);
    }
    const removers: (() => void)[] = [];
    if (mode === 'live' && supportsLiveData(symbol)) { removers.push(stream.subscribe(symbol, null, event => onEvent('quote', event)), stream.subscribe(symbol, interval, event => onEvent('candle', event))); }
    else { quoteStatus = candleStatus = 'polling'; updateStatus(); }
    void load(revision > 0);
    const timer = setInterval(load, 15000);
    return () => { historyPager.dispose(); controller.abort(); historyLoader.current = null; clearTimeout(historyWarmTimer); clearInterval(timer); removers.forEach(remove => remove()); };
  }, [symbol, interval, mode, key, revision, enabled]);
  const loadOlder = useCallback((before?: number, replenish = false) => historyLoader.current?.(before, replenish) ?? Promise.resolve(null), []);
  const data = enabled ? state.key === key ? state.data : cachedSnapshot(key) : null;
  const cached = mode === 'live' ? liveStreamClient().quote(symbol) : undefined, cachedFresh = !!cached && Date.now() - cached.receivedAt < 45000;
  const quote = cachedFresh ? cached!.quote : data?.quotes.find(q => q.symbol === symbol);
  const quoteStatus = mode === 'live' ? liveStreamClient().status(symbol,null) : undefined;
  const streamStatus: StreamStatus = streamState.key === key ? streamState.status : cachedFresh && cached?.streamed && quoteStatus === 'live' ? 'live-quotes' : quoteStatus === 'offline' || quoteStatus === 'reconnecting' ? quoteStatus : mode === 'live' ? 'connecting' : 'polling';
  return { data, quote, quoteFetchedAt: cachedFresh ? cached!.receivedAt : data?.fetchedAt, error: errorState.key===key?errorState.error:null, loading:state.key===key?loading:true, historyLoading, historyError:state.key===key?historyError:null, loadOlder, streamStatus, streamTransport:state.key===key?liveStreamClient().transport(symbol,interval):'connecting', streamError: streamState.key === key ? streamState.error : null, provider: data?.provider, refresh: () => setRevision(v => v + 1) };
}
