'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, CustomScriptInstance, CustomScriptResult } from './types';
import { runCustomScript } from './customScript';
export type CustomScriptState = { id: string; key: string; result?: CustomScriptResult; error?: string; loading: boolean };
export function useCustomIndicators(instances: CustomScriptInstance[], candles: Candle[], symbol: string, interval: string) {
  const [states, setStates] = useState<CustomScriptState[]>([]);
  const key = JSON.stringify([symbol, interval, instances]);
  const latest = useRef({ candles, key }); latest.current = { candles, key };
  useEffect(() => {
    const controller = new AbortController(); let busy = false, calculated: Candle[] | null = null, lastPublishedCheck=0;
    const published=instances.some(instance=>!!instance.publication);
    setStates(previous => instances.map(instance => ({ ...previous.find(state => state.id === instance.id && state.key === key), id: instance.id, key, loading: !!latest.current.candles.length && !instance.hidden })));
    const calculate = async () => {
      const data = latest.current.candles;
      if (busy || controller.signal.aborted || latest.current.key !== key || !data.length || data === calculated && (!published||Date.now()-lastPublishedCheck<5000)) return;
      busy = true; calculated = data;lastPublishedCheck=Date.now();
      await Promise.all(instances.filter(instance => !instance.hidden).map(async instance => {
        try {
          const result = await runCustomScript(instance.source, data, symbol, interval, instance.inputs, controller.signal,instance.publication);
          if (!controller.signal.aborted) setStates(previous => previous.map(state => state.id === instance.id ? { id: instance.id, key, result, loading: false } : state));
        } catch (error) {
          if (!controller.signal.aborted) setStates(previous => previous.map(state => state.id === instance.id ? { id: instance.id, key, error: error instanceof Error ? error.message : 'Calculation failed', loading: false } : state));
        }
      }));
      busy = false;
    };
    void calculate(); const timer = setInterval(calculate, published?1000:250);
    return () => { clearInterval(timer); controller.abort(); };
  }, [key]);
  return useMemo(() => {
    const times = new Set(candles.map(candle => candle.time));
    // Validate source bars, rather than shifted plot times: positive offsets can
    // intentionally draw beyond the last candle and negative offsets before it.
    return states.filter(state => state.key === key && (!state.result?.drawings || state.result.drawings.barTimes.every(time => times.has(time))));
  }, [states, key, candles]);
}
