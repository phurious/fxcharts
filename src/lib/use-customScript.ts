'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, CustomScriptInstance, CustomScriptResult } from './types';
import { runCustomScript } from './customScript';

export type CustomScriptState = { id: string; key: string; result?: CustomScriptResult; error?: string; loading: boolean };

function candlesFingerprint(candles: Candle[]): string {
  if (!candles.length) return '';
  const first = candles[0], last = candles[candles.length - 1];
  return `${candles.length}:${first.time}:${last.time}:${last.open}:${last.high}:${last.low}:${last.close}:${last.volume}`;
}

export function useCustomIndicators(instances: CustomScriptInstance[], candles: Candle[], symbol: string, interval: string) {
  const [states, setStates] = useState<CustomScriptState[]>([]);
  const key = JSON.stringify([symbol, interval, instances]);
  const latest = useRef({ candles, key });
  latest.current = { candles, key };

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    let calculatedFingerprint = '';
    let lastPublishedCheck = 0;
    const published = instances.some(instance => !!instance.publication);

    setStates(previous => instances.map(instance => ({
      ...previous.find(state => state.id === instance.id && state.key === key),
      id: instance.id,
      key,
      loading: !!latest.current.candles.length && !instance.hidden,
    })));

    const calculate = async () => {
      const data = latest.current.candles;
      const fp = candlesFingerprint(data);
      if (
        busy ||
        controller.signal.aborted ||
        latest.current.key !== key ||
        !data.length ||
        (fp === calculatedFingerprint && (!published || Date.now() - lastPublishedCheck < 5000))
      ) {
        return;
      }
      busy = true;
      calculatedFingerprint = fp;
      lastPublishedCheck = Date.now();

      // Pine worker serializes execution under RUN_LOCK; bounded concurrency (2)
      // keeps the worker fed while leaving HTTP/1.1 browser sockets free for SSE.
      const visible = instances.filter(instance => !instance.hidden);
      let cursor = 0;
      const runNext = async (): Promise<void> => {
        while (cursor < visible.length && !controller.signal.aborted) {
          const instance = visible[cursor++];
          try {
            const result = await runCustomScript(instance.source, data, symbol, interval, instance.inputs, controller.signal, instance.publication);
            if (!controller.signal.aborted) {
              setStates(previous => previous.map(state => state.id === instance.id ? { id: instance.id, key, result, loading: false } : state));
            }
          } catch (error) {
            if (!controller.signal.aborted) {
              setStates(previous => previous.map(state => state.id === instance.id ? { id: instance.id, key, error: error instanceof Error ? error.message : 'Calculation failed', loading: false } : state));
            }
          }
        }
      };
      await Promise.all([runNext(), runNext()]);
      busy = false;
    };

    void calculate();
    const timer = setInterval(calculate, published ? 1000 : 250);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [key]);

  return useMemo(() => {
    const times = new Set(candles.map(candle => candle.time));
    // Validate source bars, rather than shifted plot times: positive offsets can
    // intentionally draw beyond the last candle and negative offsets before it.
    return states.filter(state => state.key === key && (!state.result?.drawings || state.result.drawings.barTimes.every(time => times.has(time))));
  }, [states, key, candles]);
}
