import { ENABLED_PROVIDERS, parseMarketKey, marketExpired, type MarketRef } from './markets';
import { instrument } from './instruments';
import { aggregateCandles, intervalEnd, intervalMinutes, intervalStart, shiftInterval, sourceInterval, timeframeCode } from './timeframes';
import { mergeCandles, type HistoryPage } from './history';
import type { Candle, Interval, Quote } from './types';
import type { MarketSnapshot, StreamUpdate } from './market-stream';
import { historyMarketKey } from './history-market';

export type BrowserExchangeEvent = {type:'update';update:StreamUpdate}|{type:'status';status:'connecting'|'reconnecting'|'polling';error?:string};
type Pending = {resolve:(value:any)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>;cleanup:()=>void;provider:string};
type Resolved = {market:MarketRef;timeframes:Record<string,string>};
function browserExchangeMarket(symbol:string) {try{return instrument(symbol).market??parseMarketKey(symbol)??parseMarketKey(historyMarketKey(symbol));}catch{return null;}}
// Server-adapter providers (backtest archives, Oanda REST) have no browser
// exchange worker: their data must come from the server, never the client worker.
const SERVER_ADAPTER_PROVIDERS: Record<string, boolean> = { backtest: true, oanda: true };
export function browserExchangeAvailable(symbol?:string) {
  const market = symbol ? browserExchangeMarket(symbol) : null;
  return typeof window !== 'undefined' && !!window.location && typeof Worker !== 'undefined' && (!symbol || !!market && !['equity','index'].includes(market.assetClass??'') && !marketExpired(market) && (market.type!=='option'||!!market.expiry) && !SERVER_ADAPTER_PROVIDERS[market.provider] && ENABLED_PROVIDERS.some(provider=>provider.id===market.provider));
}
export class BrowserExchangeClient {
  private worker?:Worker;
  private sequence=0;
  private pending=new Map<number,Pending>();
  private streams=new Map<string,(event:BrowserExchangeEvent)=>void>();
  private selections=new Map<string,{symbol:string;interval:Interval|null}>();
  private retry?:ReturnType<typeof setTimeout>;
  private cooling=new Map<string,number>();
  private start() {
    if(this.worker)return this.worker;
    const worker = new Worker('/crypto-exchange-worker.js');this.worker=worker;
    worker.onmessage=event=>{
      const message=event.data;
      if(!message||typeof message!=='object')return;
      if(message.type==='fatal'){this.fail(new Error('Browser exchange worker is unavailable.'));return;}
      if(message.type==='result'||message.type==='error'){
        const job=this.pending.get(message.id);if(!job)return;
        this.pending.delete(message.id);clearTimeout(job.timer);job.cleanup();
        if(message.type==='error'){this.cooling.set(job.provider,Date.now()+30000);job.reject(new Error(String(message.error??'Direct exchange request failed.').slice(0,300)));}else job.resolve(message.result);
      }else if(message.type==='stream'&&typeof message.key==='string'){
        if(message.event?.type==='update')this.cooling.delete(parseMarketKey(message.event.update?.symbol)?.provider??'');
        this.streams.get(message.key)?.(message.event);
      }
    };
    worker.onerror=()=>this.fail(new Error('Browser exchange worker failed.'));
    worker.postMessage({type:'init',providers:ENABLED_PROVIDERS.map(provider=>provider.id)});
    for(const [key,selection] of this.selections)worker.postMessage({type:'subscribe',key,market:browserExchangeMarket(selection.symbol),interval:selection.interval,timeframe:selection.interval?timeframeCode(selection.interval):null});
    return worker;
  }
  private fail(error:Error,retry=true) {
    clearTimeout(this.retry);this.retry=undefined;
    this.worker?.terminate();this.worker=undefined;
    for(const job of this.pending.values()){clearTimeout(job.timer);job.cleanup();this.cooling.set(job.provider,Date.now()+30000);job.reject(error);}this.pending.clear();
    for(const listener of this.streams.values())listener({type:'status',status:'reconnecting',error:error.message});
    if(retry&&this.streams.size)this.retry=setTimeout(()=>{this.retry=undefined;if(this.streams.size)try{this.start();}catch{this.fail(error);}},30000);
  }
  request<T>(kind:string,symbol:string,extra:Record<string,unknown>={},signal?:AbortSignal):Promise<T>{
    const market=browserExchangeMarket(symbol);
    if(!market||!browserExchangeAvailable(symbol))return Promise.reject(new Error('Direct browser exchange data is unavailable.'));
    if(signal?.aborted)return Promise.reject(new DOMException('Cancelled','AbortError'));
    if((this.cooling.get(market.provider)??0)>Date.now())return Promise.reject(new Error('Direct browser exchange data is reconnecting.'));
    if(this.pending.size>=64)return Promise.reject(new Error('Browser exchange requests are busy.'));
    const id=++this.sequence;
    return new Promise<T>((resolve,reject)=>{
      const cancel=()=>{const job=this.pending.get(id);if(!job)return;this.pending.delete(id);clearTimeout(job.timer);job.cleanup();this.worker?.postMessage({type:'cancel',id});reject(new DOMException('Cancelled','AbortError'));};
      const timer=setTimeout(()=>{const job=this.pending.get(id);if(!job)return;this.pending.delete(id);job.cleanup();this.cooling.set(market.provider,Date.now()+30000);this.worker?.postMessage({type:'cancel',id});reject(new Error('Direct browser exchange request timed out.'));},10000);
      const cleanup=()=>signal?.removeEventListener('abort',cancel);
      this.pending.set(id,{resolve,reject,timer,cleanup,provider:market.provider});signal?.addEventListener('abort',cancel,{once:true});
      try{this.start().postMessage({type:'request',id,kind,market,...extra});}catch{const job=this.pending.get(id);this.pending.delete(id);clearTimeout(timer);job?.cleanup();this.cooling.set(market.provider,Date.now()+30000);reject(new Error('Browser exchange worker could not start.'));}
    });
  }
  subscribe(symbol:string,interval:Interval|null,listener:(event:BrowserExchangeEvent)=>void){
    if(!browserExchangeAvailable(symbol))throw new Error('Direct browser exchange streaming is unavailable.');
    const key=symbol+'|'+(interval??'ticker');this.streams.set(key,listener);this.selections.set(key,{symbol,interval});
    try{this.start().postMessage({type:'subscribe',key,market:browserExchangeMarket(symbol),interval,timeframe:interval?timeframeCode(interval):null});}
    catch{this.streams.delete(key);this.selections.delete(key);throw new Error('Browser exchange worker could not start.');}
    return()=>{this.streams.delete(key);this.selections.delete(key);this.worker?.postMessage({type:'unsubscribe',key});if(!this.streams.size){clearTimeout(this.retry);this.retry=undefined;}};
  }
  dispose(){this.streams.clear();this.selections.clear();this.fail(new DOMException('Cancelled','AbortError'),false);this.cooling.clear();}
}
let client:BrowserExchangeClient|undefined;
export const browserExchangeClient=()=>client??=new BrowserExchangeClient();
export function disposeBrowserExchanges(){client?.dispose();client=undefined;}

async function fetchCandles(symbol:string,interval:Interval,since?:number,signal?:AbortSignal):Promise<{candles:Candle[];market:MarketRef;base:Interval}>{
  const client=browserExchangeClient(),resolved=await client.request<Resolved>('resolve',symbol,{},signal);
  const base=sourceInterval(resolved.timeframes,interval);if(!base)throw new Error('This browser exchange does not support the timeframe.');
  const limit=Math.min(2000,Math.ceil(500*intervalMinutes(interval)/intervalMinutes(base))+(base===interval?0:2));
  const rows=await client.request<Candle[]>('candles',symbol,{timeframe:timeframeCode(base),since:since===undefined?undefined:since*1000,limit},signal);
  const option=resolved.market.type==='option';
  if(!Array.isArray(rows)||rows.some(row=>!row||![row.time,row.open,row.high,row.low,row.close,row.volume].every(Number.isFinite)||row.time<=0||(option?Math.min(row.open,row.close,row.low)<0:Math.min(row.open,row.close,row.low)<=0)||row.high<Math.max(row.open,row.close)||row.low>Math.min(row.open,row.close)||row.volume<0))throw new Error('Invalid browser exchange candles.');
  const aggregated=aggregateCandles(rows.filter(row=>!resolved.market.expiry||row.time*1000<resolved.market.expiry),interval,base);
  return {candles:since===undefined?aggregated.slice(-500):aggregated.slice(0,500),market:{...instrument(symbol).market,...resolved.market},base};
}
export async function browserExchangeSnapshot(symbol:string,interval:Interval):Promise<MarketSnapshot>{
  const result=await fetchCandles(symbol,interval);if(!result.candles.length&&result.market.type!=='option')throw new Error('No browser exchange candles are available.');
  return {candles:result.candles,quotes:[],market:result.market,provider:ENABLED_PROVIDERS.find(provider=>provider.id===result.market.provider)?.name,mode:'live',candleSource:'exchange',historyStorage:'disabled',fetchedAt:Date.now(),...(result.base!==interval?{aggregation:{sourceInterval:result.base,interval}}:{})};
}
export async function browserExchangeHistory(symbol:string,interval:Interval,before:number,signal?:AbortSignal):Promise<HistoryPage>{
  const end=intervalStart(before,interval),start=Math.max(0,shiftInterval(end,interval,-500));let cursor=start,candles:Candle[]=[],limitReason:string|undefined;
  for(let page=0;page<10&&cursor<end;page++){
    const result=await fetchCandles(symbol,interval,cursor,signal);if(!result.candles.length)break;
    const older=result.candles.filter(candle=>candle.time>=cursor&&candle.time<end);
    if(!older.length){if(result.candles.some(candle=>candle.time>=end))limitReason='This exchange only returned recent bars; older history is unavailable from this source.';break;}
    candles=mergeCandles(candles,older);const next=intervalEnd(older.at(-1)!.time,interval);if(next<=cursor)break;cursor=next;
  }
  return {candles,nextBefore:start,source:'exchange',...(limitReason?{limitReason}:{})};
}
export async function browserExchangeQuotes(symbols:string[],signal?:AbortSignal):Promise<{quotes:Quote[];remaining:string[]}>{
  const quotes:Quote[]=[],remaining:string[]=[];
  for(let i=0;i<symbols.length;i+=4){await Promise.all(symbols.slice(i,i+4).map(async symbol=>{
    if(!browserExchangeAvailable(symbol)){remaining.push(symbol);return;}
    try{const quote=await browserExchangeClient().request<Quote>('ticker',symbol,{},signal);const option=browserExchangeMarket(symbol)?.type==='option';if(!quote||quote.symbol!==browserExchangeMarket(symbol)?.key||![quote.price,quote.open,quote.high,quote.low,quote.volume,quote.change].every(Number.isFinite)||(option?Math.min(quote.price,quote.open,quote.low)<0:Math.min(quote.price,quote.open,quote.low)<=0)||quote.high<quote.low||quote.volume<0)throw new Error('Invalid browser exchange quote.');quotes.push({...quote,symbol});}catch{if(signal?.aborted)throw new DOMException('Cancelled','AbortError');remaining.push(symbol);}
  }));}
  return {quotes,remaining};
}
