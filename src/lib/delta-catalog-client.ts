'use client';
import {useEffect,useState} from 'react';
import {requestJson} from './client-request';
import {cacheProvider,decodeCatalog,packCatalog,type SymbolCatalog} from './symbol-catalog';
import {ENABLED_PROVIDERS,isDeltaProvider,type MarketRef} from './markets';
const pending=new Map<string,Promise<SymbolCatalog[string]>>();
export function refreshDeltaCatalog(provider:string,_signal?:AbortSignal):Promise<SymbolCatalog[string]>{
  let active=pending.get(provider);if(active)return active;
  const signal=AbortSignal.timeout(15000);
  active=(async()=>{
    for(let attempt=0;attempt<20;attempt++){
      const data=await requestJson<{markets:MarketRef[];loading:boolean;updatedAt?:number;errors:{error:string}[]}>('/api/symbols?'+new URLSearchParams({provider,catalog:'1'}),{signal,cache:'no-store'});
      if(data.errors.length)throw new Error(data.errors[0].error);
      if(!data.loading){const catalog=decodeCatalog(provider,packCatalog({markets:data.markets,updated:data.updatedAt??Date.now()}));await cacheProvider(provider,catalog);return catalog;}
      await new Promise<void>(resolve=>{const timer=setTimeout(done,500);function done(){clearTimeout(timer);signal.removeEventListener('abort',done);resolve();}signal.addEventListener('abort',done,{once:true});});
      if(signal.aborted)throw new DOMException('Cancelled','AbortError');
    }throw new Error('Delta listings are taking longer than expected.');
  })();pending.set(provider,active);active.finally(()=>{if(pending.get(provider)===active)pending.delete(provider);}).catch(()=>{});return active;
}
export function useDeltaCatalogRefresh(enabled:boolean,provider:string,onUpdate:(id:string,catalog:SymbolCatalog[string])=>void,onError:(id:string,error:string)=>void){
  const [refreshing,setRefreshing]=useState(false);
  useEffect(()=>{setRefreshing(false);if(!enabled)return;const controller=new AbortController();let busy=false;
    async function refresh(){if(busy||controller.signal.aborted||document.visibilityState==='hidden')return;busy=true;try{const targets=ENABLED_PROVIDERS.filter(item=>isDeltaProvider(item.id)&&(provider==='all'||provider===item.id)).map(item=>item.id);if(targets.length)setRefreshing(true);await Promise.all(targets.map(async id=>{try{const data=await refreshDeltaCatalog(id,controller.signal);if(!controller.signal.aborted)onUpdate(id,data);}catch(error){if(!controller.signal.aborted)onError(id,(error as Error).message);}}));}finally{busy=false;if(!controller.signal.aborted)setRefreshing(false);}}
    void refresh();const timer=setInterval(()=>void refresh(),60000),visibility=()=>{if(document.visibilityState==='visible')void refresh();};document.addEventListener('visibilitychange',visibility);window.addEventListener('online',visibility);window.addEventListener('firstchartview-delta-expiry',visibility);
    return()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('online',visibility);window.removeEventListener('firstchartview-delta-expiry',visibility);};
  },[enabled,provider,onUpdate,onError]);
  return refreshing;
}
