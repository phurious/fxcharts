import type { Candle, Interval, CustomScriptInputValue } from './types';
import { instrument, supportsLiveData } from './instruments';
import { intervalEnd } from './timeframes';
import { assertSupportedStrategy, parseCustomScriptInputs } from './customScript';

export const MAX_BACKTEST_BARS = 20000;
export const DEFAULT_STRATEGY_SOURCE = [
  'export default {',
  '  kind: "firstchartview.builtin-strategy",',
  '  id: "ema-crossover",',
  '  parameters: { fastLength: 9, slowLength: 21 },',
  '};',
].join('\n');

export type BacktestSettings = {
  initialCapital: number; commissionPercent: number; slippageTicks: number;
  tickSize: number; pointValue: number; quantityType: 'percent_of_equity' | 'fixed';
  quantity: number; pyramiding: number; from?: number; to?: number;
};
export const defaultBacktestSettings = (symbol: string): BacktestSettings => ({
  initialCapital: 100000, commissionPercent: 0.1, slippageTicks: 1,
  tickSize: 10 ** -(instrument(symbol).precision ?? 2), pointValue: 1,
  quantityType: 'percent_of_equity', quantity: 10, pyramiding: 1,
});
export type BacktestTrade = {
  id: string; entryId: string; exitId: string | null; side: 'long' | 'short'; quantity: number;
  entryTime: number; exitTime: number | null; entryPrice: number; exitPrice: number | null;
  profit: number | null; commission: number; status: 'open' | 'closed';
};
export type BacktestResult = {
  title: string; symbol: string; interval: Interval; currency: string; bars: number;
  from: number; to: number; settings: BacktestSettings; runAt: number;
  initialCapital: number; equity: number; netProfit: number; openProfit: number;
  totalReturn: number; maxDrawdown: number; maxDrawdownPercent: number;
  winRate: number | null; profitFactor: number | null; profitFactorInfinite: boolean; totalCommission: number;
  closedTrades: number; openTrades: number; pendingOrders: number;
  trades: BacktestTrade[]; equityCurve: { time: number; equity: number; benchmark: number; drawdown: number }[];
  inputs: { id: string; title: string; type: string; defval: CustomScriptInputValue }[];
};
export type BacktestDraft = { id: string; name: string; source: string };

export function validateBacktestSettings(settings: BacktestSettings): BacktestSettings {
  const bounds = { initialCapital: [1, 1e12], commissionPercent: [0, 10], slippageTicks: [0, 10000], tickSize: [1e-12, 1e9], pointValue: [1e-12, 1e9], quantity: [1e-12, 1e12], pyramiding: [1, 20] };
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const value = settings[key as keyof typeof bounds];
    if (!Number.isFinite(value) || value < min || value > max) throw new Error('Invalid ' + key + '.');
  }
  if (!['percent_of_equity', 'fixed'].includes(settings.quantityType) || settings.quantityType === 'percent_of_equity' && settings.quantity > 100) throw new Error('Order size must be 0–100% of equity or a positive fixed quantity.');
  if (!Number.isInteger(settings.slippageTicks) || !Number.isInteger(settings.pyramiding)) throw new Error('Slippage ticks and pyramiding must be whole numbers.');
  for (const time of [settings.from, settings.to]) if (time !== undefined && (!Number.isFinite(time) || time < 0)) throw new Error('Invalid test date.');
  if (settings.from !== undefined && settings.to !== undefined && settings.from > settings.to) throw new Error('Start date must be before end date.');
  return { ...settings };
}

export function backtestCandles(candles: Candle[], interval: Interval, settings: BacktestSettings, now = Date.now() / 1000) {
  const bars = candles.filter(c => c.time >= (settings.from ?? 0) && c.time <= (settings.to ?? Infinity) && intervalEnd(c.time, interval) <= now);
  if (bars.length < 2) throw new Error('Load at least two completed candles within the selected dates.');
  if (bars.length > MAX_BACKTEST_BARS) throw new Error('Select at most 20,000 candles per test. Narrow the date range.');
  for (let i = 0; i < bars.length; i++) {
    const c = bars[i];
    if (![c.time, c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite) || c.low <= 0 || c.low > Math.min(c.open, c.close) || c.high < Math.max(c.open, c.close, c.low) || c.volume < 0 || i > 0 && c.time <= bars[i - 1].time) throw new Error('Historical candles must be valid and sorted without duplicates.');
  }
  return bars;
}

export function runBacktest(source: string, candles: Candle[], symbol: string, interval: Interval, settings: BacktestSettings, inputs: Record<string, CustomScriptInputValue> = {}, signal?: AbortSignal): Promise<BacktestResult> {
  assertSupportedStrategy(source); validateBacktestSettings(settings);
  if (!supportsLiveData(symbol)) throw new Error('Choose a live crypto market.');
  const selected = instrument(symbol);
  if (selected.market?.type === 'option') throw new Error('Option backtesting needs a contract and expiry settlement model. Use this chart for indicators and replay.');
  if (selected.market?.settle && selected.market.settle !== selected.market.quote) throw new Error('Inverse contracts need a different settlement model. Choose a spot or linear contract.');
  const bars = backtestCandles(candles, interval, settings);
  const safeInputs = parseCustomScriptInputs(inputs);
  // Community edition runtime: a transparent, dependency-free EMA crossover
  // simulator. It intentionally does not evaluate source text from a third
  // party language runtime. The JavaScript strategy API will replace this
  // transitional built-in strategy surface.
  return Promise.resolve(runBuiltInEmaBacktest(bars, symbol, interval, settings, safeInputs, selected.quoteCurrency ?? 'USD'));
  /* Legacy worker implementation retained temporarily for migration typing.
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Cancelled', 'AbortError')); return; }
    const worker = new Worker('/backtest-worker.js?protocol=ready-1');
    let finished = false, started = false;
    let timeout: ReturnType<typeof setTimeout>;
    const finish = (error?: Error, result?: BacktestResult) => {
      if (finished) return;
      finished = true; clearTimeout(timeout); worker.terminate(); signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(result!);
    };
    const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
    timeout = setTimeout(() => finish(new Error('The backtesting runtime took too long to load. Check your connection and retry.')), 20000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = () => finish(new Error('The backtesting engine could not start. Reload and retry.'));
    worker.onmessage = ({ data }) => {
      if (data?.ready === true && data.protocol === 'legacy-runtime-disabled') {
        if (started || finished) return;
        started = true; clearTimeout(timeout);
        timeout = setTimeout(() => finish(new Error('Backtest exceeded 15 seconds. Reduce the date range or simplify the strategy.')), 15000);
        worker.postMessage({ source, symbol, interval, settings, inputs: safeInputs, currency: selected.quoteCurrency ?? 'USD', base: selected.short,
          candles: bars.map(c => ({ ...c, openTime: c.time * 1000, closeTime: intervalEnd(c.time, interval) * 1000 })) });
        return;
      }
      if (data?.error) finish(new Error(String(data.error)));
      else if (data?.result && Array.isArray(data.result.trades) && Array.isArray(data.result.equityCurve) && Number.isFinite(data.result.equity)) finish(undefined, data.result);
      else finish(new Error('Invalid backtest result.'));
    };
  });
  */
}

function runBuiltInEmaBacktest(bars: Candle[], symbol: string, interval: Interval, settings: BacktestSettings, inputs: Record<string, CustomScriptInputValue>, currency: string): BacktestResult {
  const fastLength = Number(inputs.fastLength ?? 9), slowLength = Number(inputs.slowLength ?? 21);
  if (!Number.isInteger(fastLength) || !Number.isInteger(slowLength) || fastLength < 1 || slowLength < 2 || fastLength >= slowLength || slowLength > 500) throw new Error('EMA lengths must be whole numbers with fast length below slow length.');
  const alphaFast = 2 / (fastLength + 1), alphaSlow = 2 / (slowLength + 1);
  let fast = bars[0].close, slow = bars[0].close, previousFast = fast, previousSlow = slow;
  let cash = settings.initialCapital, position: BacktestTrade | null = null, peak = cash, maxDrawdown = 0, totalCommission = 0;
  const trades: BacktestTrade[] = [], equityCurve: BacktestResult['equityCurve'] = [];
  const slippage = settings.slippageTicks * settings.tickSize;
  const closePosition = (bar: Candle) => {
    if (!position) return;
    const exitPrice = Math.max(settings.tickSize, bar.close - slippage);
    const exitCommission = exitPrice * position.quantity * settings.pointValue * settings.commissionPercent / 100;
    const gross = (exitPrice - position.entryPrice) * position.quantity * settings.pointValue;
    position.exitTime = bar.time; position.exitPrice = exitPrice; position.commission += exitCommission; position.profit = gross - position.commission; position.status = 'closed';
    cash += position.profit; totalCommission += exitCommission; trades.push(position); position = null;
  };
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    if (i > 0) {
      previousFast = fast; previousSlow = slow;
      fast += alphaFast * (bar.close - fast); slow += alphaSlow * (bar.close - slow);
      const crossUp = previousFast <= previousSlow && fast > slow, crossDown = previousFast >= previousSlow && fast < slow;
      if (crossDown) closePosition(bar);
      if (crossUp && !position) {
        const entryPrice = bar.close + slippage;
        const budget = settings.quantityType === 'percent_of_equity' ? cash * settings.quantity / 100 : settings.quantity * entryPrice * settings.pointValue;
        const quantity = Math.max(0, budget / (entryPrice * settings.pointValue));
        if (quantity > 0) {
          const commission = entryPrice * quantity * settings.pointValue * settings.commissionPercent / 100;
          cash -= commission; totalCommission += commission;
          position = { id: `ema-${bar.time}`, entryId: 'EMA cross', exitId: null, side: 'long', quantity, entryTime: bar.time, exitTime: null, entryPrice, exitPrice: null, profit: null, commission, status: 'open' };
        }
      }
    }
    const openProfit = position ? (bar.close - position.entryPrice) * position.quantity * settings.pointValue : 0;
    const equity = cash + openProfit; peak = Math.max(peak, equity); maxDrawdown = Math.max(maxDrawdown, peak - equity);
    equityCurve.push({ time: bar.time, equity, benchmark: settings.initialCapital * bar.close / bars[0].close, drawdown: peak ? (peak - equity) / peak * 100 : 0 });
  }
  const equity = equityCurve.at(-1)!.equity, closed = trades.filter(trade => trade.status === 'closed'), winners = closed.filter(trade => (trade.profit ?? 0) > 0);
  const gains = closed.filter(trade => (trade.profit ?? 0) > 0).reduce((sum, trade) => sum + (trade.profit ?? 0), 0);
  const losses = -closed.filter(trade => (trade.profit ?? 0) < 0).reduce((sum, trade) => sum + (trade.profit ?? 0), 0);
  return { title: 'EMA crossover (built-in)', symbol, interval, currency, bars: bars.length, from: bars[0].time, to: bars.at(-1)!.time, settings, runAt: Date.now(), initialCapital: settings.initialCapital, equity, netProfit: equity - settings.initialCapital, openProfit: position ? equity - cash : 0, totalReturn: (equity - settings.initialCapital) / settings.initialCapital * 100, maxDrawdown, maxDrawdownPercent: settings.initialCapital ? maxDrawdown / settings.initialCapital * 100 : 0, winRate: closed.length ? winners.length / closed.length * 100 : null, profitFactor: losses ? gains / losses : gains ? null : null, profitFactorInfinite: !!gains && !losses, totalCommission, closedTrades: closed.length, openTrades: position ? 1 : 0, pendingOrders: 0, trades: position ? [...trades, position] : trades, equityCurve, inputs: [{ id: 'fastLength', title: 'Fast length', type: 'integer', defval: fastLength }, { id: 'slowLength', title: 'Slow length', type: 'integer', defval: slowLength }] };
}

export function backtestCsv(result: BacktestResult) {
  const cell = (value: unknown) => '"' + String(value ?? '').replaceAll('"', '""') + '"';
  const rows = [['Entry UTC', 'Exit UTC', 'Side', 'Quantity', 'Entry price', 'Exit price', 'Net profit', 'Commission', 'Currency', 'Status'],
    ...result.trades.map(t => [new Date(t.entryTime * 1000).toISOString(), t.exitTime === null ? '' : new Date(t.exitTime * 1000).toISOString(), t.side, t.quantity, t.entryPrice, t.exitPrice, t.profit, t.commission, result.currency, t.status])];
  return rows.map(row => row.map(cell).join(',')).join('\n');
}
