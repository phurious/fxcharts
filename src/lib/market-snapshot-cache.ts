'use client';
import { requestJson } from './client-request';
import { mergeCandles } from './history';
import { isSupportedSymbol, supportsLiveData, registerMarket } from './instruments';
import type { MarketSnapshot } from './market-stream';
import type { FeedMode, Interval } from './types';
import { browserCryptoEnabled, browserCryptoMarket, browserCryptoSnapshot } from './browser-crypto-data';
import { browserExchangeAvailable, browserExchangeSnapshot } from './browser-exchange-client';

type Entry={data:MarketSnapshot;savedAt:number;checkedAt:number};
const snapshots=new Map<string,Entry>(),pending=new Map<string,Promise<MarketSnapshot>>();
const epochs=new Map<string,number>();
export function invalidateMarketSnapshot(key:string){snapshots.delete(key);pending.delete(key);epochs.set(key,(epochs.get(key)??0)+1);}
export const marketSnapshotKey=(scope:string,symbol:string,interval:Interval,mode:FeedMode)=>`${scope}|${symbol}:${interval}:${mode}`;
export function cachedMarketSnapshot(key:string){const entry=snapshots.get(key);return entry&&Date.now()-entry.savedAt<300000?entry.data:null;}
export function saveMarketSnapshot(key:string,data:MarketSnapshot,checkedAt?:number){
  if(data.market)registerMarket(data.market);
  const old=snapshots.get(key);snapshots.delete(key);snapshots.set(key,{data,savedAt:Date.now(),checkedAt:checkedAt??old?.checkedAt??0});
  while(snapshots.size>48)snapshots.delete(snapshots.keys().next().value!);
}

/** Candle requests exclude quotes/archiving from the response's critical path.
 * Prefetch and a foreground selection share the same request and identity. */
export function requestMarketSnapshot(scope:string,symbol:string,interval:Interval,mode:FeedMode,fresh=false):Promise<MarketSnapshot>{
  const key=marketSnapshotKey(scope,symbol,interval,mode),existing=pending.get(key),cached=snapshots.get(key);
  const epoch=epochs.get(key)??0;
  if(existing)return existing;
  if(!fresh&&cached&&Date.now()-cached.checkedAt<5000)return Promise.resolve(cached.data);
  const load = async () => {
    if (mode === 'live' && browserCryptoEnabled() && browserCryptoMarket(symbol)) {
      try { return await browserCryptoSnapshot(symbol,interval,fresh); } catch { /* CORS, availability and region restrictions retain the server fallback. */ }
    }
    if(mode==='live'&&!browserCryptoMarket(symbol)&&browserExchangeAvailable(symbol)) {
      try{return await browserExchangeSnapshot(symbol,interval);}catch(error){if(error instanceof Error&&error.name==='AbortError')throw error;}
    }
    return requestJson<MarketSnapshot>('/api/market?'+new URLSearchParams({symbol,interval,mode,candlesOnly:'1'}),{signal:AbortSignal.timeout(15000),...(fresh?{cache:'reload' as const}:{})});
  };
  const task=load().then(data=>{
    if(epoch!==(epochs.get(key)??0))return data;
    const old=snapshots.get(key)?.data;
    const merged=old?{...data,candles:mergeCandles(old.candles,data.candles),quotes:data.quotes.length?data.quotes:old.quotes,history:data.history??old.history}:data;
    saveMarketSnapshot(key,merged,Date.now());return merged;
  });
  pending.set(key,task);
  void task.finally(()=>{if(pending.get(key)===task)pending.delete(key);}).catch(()=>{});
  return task;
}

/** One background worker leaves the exchange's capacity available for the
 * visible chart. Cancel stops queued work, not a request a chart may reuse. */
export function prefetchMarketSnapshots(scope:string,symbols:string[],interval:Interval,mode:FeedMode,selected:string){
  let stopped=false;
  const queue=[...new Set(symbols)].filter(s=>s!==selected&&isSupportedSymbol(s)&&supportsLiveData(s)).slice(0,32);
  void(async()=>{for(const symbol of queue){if(stopped)return;const entry=snapshots.get(marketSnapshotKey(scope,symbol,interval,mode));if(entry&&Date.now()-entry.checkedAt<60000)continue;try{await requestMarketSnapshot(scope,symbol,interval,mode);}catch{/* Foreground selection will expose real feed errors. */}}})();
  return()=>{stopped=true;};
}
