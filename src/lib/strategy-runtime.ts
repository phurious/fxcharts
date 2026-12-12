import { defaultBacktestSettings, runBacktest, type BacktestResult, type BacktestSettings } from './backtest';
import { intervalEnd } from './timeframes';
import type { Candle, Interval, CustomScriptInputValue } from './types';

export type StrategyRequest = { source: string; candles: Candle[]; symbol: string; interval: Interval; settings: BacktestSettings; inputs: Record<string, CustomScriptInputValue> };
export type StrategyState = { key: string; settings: BacktestSettings; result: BacktestResult | null; loading: boolean; error: string | null };
export function strategyScope(layout: string | undefined, chart: string, symbol: string, interval: Interval, replay: boolean, strategy: string) {
  return JSON.stringify([layout ?? '', chart, symbol, interval, replay, strategy]);
}
// Only completed OHLC participates in the identity. Quote updates and the
// changing last candle must not repeatedly launch historical calculations.
export function strategyHistoryKey(candles: Candle[], interval: Interval, now = Date.now() / 1000) {
  return JSON.stringify(candles.filter(c => intervalEnd(c.time, interval) <= now).map(c => [c.time, c.open, c.high, c.low, c.close, c.volume]));
}
export function strategyRequestKey(request: StrategyRequest, history = strategyHistoryKey(request.candles, request.interval)) {
  return JSON.stringify([request.source, request.symbol, request.interval, request.inputs, request.settings, history]);
}

/** One runtime per account workspace, shared by chart panes and the tester. */
export class StrategyRuntime {
  private states = new Map<string, StrategyState>();
  private jobs = new Map<string, { key: string; abort: AbortController; promise: Promise<BacktestResult> }>();
  private listeners = new Set<() => void>();
  private revision = 0;
  private running = 0;
  private queue: (() => void)[] = [];
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.revision;
  get(scope: string) { return this.states.get(scope); }
  settings(scope: string, symbol: string) { return this.states.get(scope)?.settings ?? defaultBacktestSettings(symbol); }
  private publish(scope: string, state: StrategyState) {
    this.states.delete(scope); this.states.set(scope, state);
    // Retain settings/results while the tester is closed, with bounded memory.
    if (this.states.size > 64) {
      const oldest = [...this.states.keys()].find(key => !this.jobs.has(key));
      if (oldest) this.states.delete(oldest);
    }
    this.revision++; this.listeners.forEach(listener => listener());
  }
  run(scope: string, request: StrategyRequest, key = strategyRequestKey(request)): Promise<BacktestResult> {
    const cached = this.states.get(scope), pending = this.jobs.get(scope);
    if (pending?.key === key) return pending.promise;
    if (cached?.key === key && cached.result) return Promise.resolve(cached.result);
    pending?.abort.abort();
    const abort = new AbortController();
    const promise = new Promise<BacktestResult>((resolve, reject) => {
      const start = () => {
        if (abort.signal.aborted) { reject(new DOMException('Cancelled', 'AbortError')); this.queue.shift()?.(); return; }
        this.running++;
        // runBacktest can throw during validation before returning a promise.
        Promise.resolve().then(() => runBacktest(request.source, request.candles, request.symbol, request.interval, request.settings, request.inputs, abort.signal))
          .then(resolve, reject).finally(() => { this.running--; this.queue.shift()?.(); });
      };
      if (this.running < 2) start(); else this.queue.push(start);
    });
    this.jobs.set(scope, { key, abort, promise });
    this.publish(scope, { key, settings: request.settings, result: null, loading: true, error: null });
    promise.then(result => {
      if (this.jobs.get(scope)?.abort !== abort || abort.signal.aborted) return;
      this.jobs.delete(scope);
      this.publish(scope, { key, settings: request.settings, result, loading: false, error: null });
    }, cause => {
      if (this.jobs.get(scope)?.abort !== abort || abort.signal.aborted) return;
      this.jobs.delete(scope);
      this.publish(scope, { key, settings: request.settings, result: null, loading: false, error: cause instanceof Error ? cause.message : 'Strategy calculation failed.' });
    });
    return promise;
  }
  ensure(scope: string, request: StrategyRequest, key: string) {
    const state = this.states.get(scope);
    // A manual tester run may have replaced a pending automatic default run.
    if (state && JSON.stringify(state.settings) !== JSON.stringify(request.settings)) return;
    if (state?.key === key) return;
    void this.run(scope, request, key).catch(() => {});
  }
  retain(scopes: Set<string>) {
    for (const [scope, job] of this.jobs) if (!scopes.has(scope)) { job.abort.abort(); this.jobs.delete(scope); this.states.delete(scope); }
  }
  cancel(scope: string) {
    const state = this.states.get(scope);
    this.jobs.get(scope)?.abort.abort(); this.jobs.delete(scope);
    if (state) this.publish(scope, { ...state, loading: false, error: 'Calculation stopped. Run backtest to retry.' });
  }
  dispose() {
    this.jobs.forEach(job => job.abort.abort()); this.jobs.clear();
    this.queue.splice(0).forEach(start => start());
    this.states.clear(); this.listeners.clear();
  }
}
