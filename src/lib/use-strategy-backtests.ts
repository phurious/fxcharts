'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { strategyHistoryKey, strategyRequestKey, strategyScope, type StrategyRuntime } from './strategy-runtime';
import type { Candle, Interval, CustomScriptInstance } from './types';

export function useStrategyBacktests(runtime: StrategyRuntime, layout: string | undefined, chart: string, symbol: string, interval: Interval, replay: boolean, strategies: CustomScriptInstance[], candles: Candle[]) {
  const revision = useSyncExternalStore(runtime.subscribe, runtime.snapshot, runtime.snapshot);
  const enabled = strategies.length > 0;
  const history = useMemo(() => enabled ? strategyHistoryKey(candles, interval) : '', [candles, interval, enabled]);
  const requests = strategies.map(strategy => {
    const scope = strategyScope(layout, chart, symbol, interval, replay, strategy.id);
    const request = { source: strategy.source, inputs: strategy.inputs, candles, symbol, interval, settings: runtime.settings(scope, symbol) };
    return { id: strategy.id, scope, request, key: strategyRequestKey(request, history) };
  });
  const executionKey = JSON.stringify(requests.map(item => [item.scope, item.key]));
  useEffect(() => {
    if (candles.length < 2) return;
    requests.forEach(item => runtime.ensure(item.scope, item.request, item.key));
  }, [runtime, executionKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => requests.map(item => {
    const state = runtime.get(item.scope);
    return { id: item.id, scope: item.scope, result: state?.key === item.key ? state.result : null, loading: !state || state.key !== item.key || state.loading, error: state?.key === item.key ? state.error : null };
  }), [runtime, executionKey, revision]); // eslint-disable-line react-hooks/exhaustive-deps
}
