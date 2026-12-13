'use client';
import { useEffect, useState } from 'react';
import type { PublicTrade } from './types';
import { requestJson } from './hooks';
type TradeWindow={trades:PublicTrade[];recordedFrom:number|null;recordedTo:number|null;limited:boolean;partial:boolean;refreshError?:string};
const EMPTY:PublicTrade[]=[];
export function useChartTrades(symbol:string,from:number,before:number,enabled:boolean,replay:boolean){
  const key=`${symbol}:${from}:${before}`;
  const [value,setValue]=useState<{key:string;data:TradeWindow}|null>(null),[error,setError]=useState<string|null>(null);
  useEffect(()=>{
    if(!enabled||!Number.isFinite(from)||!Number.isFinite(before)||before<=from)return;
    const controller=new AbortController();let busy=false;setError(null);
    const load=async()=>{if(busy)return;busy=true;try{const data=await requestJson<TradeWindow>('/api/chart-trades?'+new URLSearchParams({symbol,from:String(from),before:String(before)}),{signal:controller.signal});if(!controller.signal.aborted){setValue({key,data});setError(data.refreshError??null);}}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Trade history unavailable');}finally{busy=false;}};
    void load();const timer=replay?null:setInterval(load,10000);return()=>{controller.abort();if(timer)clearInterval(timer);};
  },[key,enabled,replay,symbol,from,before]);
  // During replay the window advances every step; show the previous window's
  // ticks instead of flickering to loading while the next fetch is in flight.
  const data=enabled&&value?value.data:null;return {trades:data?.trades??EMPTY,data,error:enabled?error:null,loading:enabled&&!value&&!error};
}
