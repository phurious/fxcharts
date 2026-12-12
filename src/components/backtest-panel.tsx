'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, Maximize, Minimize, Minus, Play, Plus, Settings2, Square, X } from 'lucide-react';
import { backtestCsv, defaultBacktestSettings, type BacktestResult, type BacktestSettings } from '@/lib/backtest';
import { strategyScope, type StrategyRuntime } from '@/lib/strategy-runtime';
import { useStrategyBacktests } from '@/lib/use-strategy-backtests';
import { recordFeatureEvent, recordFeatureEventOnce } from '@/lib/feature-analytics';
import { assertSupportedStrategy } from '@/lib/customScript';
import { instrument } from '@/lib/instruments';
import { intervalEnd } from '@/lib/timeframes';
import type { Candle, Interval, CustomScriptInstance, CustomScriptInputValue } from '@/lib/types';
import { Modal } from './modal';
import { IconButton } from './ui';

type Props = { strategyRuntime: StrategyRuntime; chartId: string; layoutId?: string; replay: boolean; symbol: string; interval: Interval; candles: Candle[]; strategies: CustomScriptInstance[]; request?: { id: string; strategyId: string }; locked?: boolean; onUpdate: (id: string, source: string, inputs: Record<string, CustomScriptInputValue>) => void; onRemove: (id: string) => void; onAdd: () => void; onEditor: () => void; onAddExample: () => void; historyLoading: boolean; historyError: string | null; onOlder: () => Promise<unknown>; onClose: () => void; maximized: boolean; onMaximize: () => void };
const money = (value: number | null) => value === null ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const date = (time: number) => new Date(time * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
const localDate = (time?: number) => time === undefined ? '' : new Date(time * 1000).toISOString().slice(0, 16);

function EquityCurve({ result, benchmark }: { result: BacktestResult; benchmark: boolean }) {
  const points = result.equityCurve;
  const values = points.flatMap(p => benchmark ? [p.equity, p.benchmark] : [p.equity]);
  const low = Math.min(...values), high = Math.max(...values), range = high - low || Math.max(high * .01, 1);
  const y = (value: number) => 174 - (value - low) / range * 150;
  const path = (key: 'equity' | 'benchmark') => points.map((p, i) => (i ? 'L' : 'M') + (i / Math.max(1, points.length - 1) * 900) + ',' + y(p[key])).join(' ');
  return <figure className="backtest-equity"><figcaption><span>Equity · {result.currency}</span><span className="backtest-legend"><i />Strategy{benchmark && <><i className="benchmark" />Buy & hold</>}</span></figcaption>
    <div className="backtest-curve-plot"><div className="backtest-axis-values">{[0, .5, 1].map(f => <span key={f} style={{ top: (24 + f * 150) / 208 * 100 + '%' }}>{new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(high - f * (high - low))}</span>)}</div>
    <svg viewBox="0 0 900 208" role="img" aria-label="Strategy equity curve from historical backtest" preserveAspectRatio="none">
      {[0, .5, 1].map(f => <line key={f} x1="0" x2="900" y1={24 + f * 150} y2={24 + f * 150} stroke="#ebebeb" />)}
      {benchmark && <path d={path('benchmark')} fill="none" stroke="#9b9fa8" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
      <path d={path('equity')} fill="none" stroke="#2962ff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg></div><div className="backtest-axis-dates"><span>{date(result.from).slice(0, 10)}</span><span>{date(result.to).slice(0, 10)}</span></div></figure>;
}

export function BacktestPanel({ strategyRuntime, chartId, layoutId, replay, symbol, interval, candles, strategies, request, locked = false, onUpdate, onRemove, onAdd, onEditor, onAddExample, historyLoading, historyError, onOlder, onClose, maximized, onMaximize }: Props) {
  const [selected, setSelected] = useState(request?.strategyId ?? strategies[0]?.id ?? '');
  const active = strategies.find(strategy => strategy.id === selected) ?? strategies[0];
  const scope = strategyScope(layoutId, chartId, symbol, interval, replay, active?.id ?? '');
  const shared = useStrategyBacktests(strategyRuntime, layoutId, chartId, symbol, interval, replay, active ? [active] : [], candles)[0];
  const [source, setSource] = useState(active?.source ?? '');
  const [settings, setSettings] = useState<BacktestSettings>(() => strategyRuntime.settings(scope, symbol));
  const [inputs, setInputs] = useState<Record<string, CustomScriptInputValue>>(active?.inputs ?? {});
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'overview' | 'trades' | 'source' | 'properties'>('overview');
  const [configuring, setConfiguring] = useState(false), [benchmark, setBenchmark] = useState(true), [limit, setLimit] = useState(100);
  const controller = useRef<AbortController | null>(null);
  const resultSource = useRef('');
  const resultInputs = useRef('');
  const processedRequest = useRef<string | null>(null);
  const quoteCurrency = instrument(symbol).quoteCurrency ?? 'USD';
  const hasHistory = candles.length >= 2 && intervalEnd(candles[1].time, interval) <= Date.now() / 1000;
  useEffect(() => () => { controller.current?.abort(); processedRequest.current = null; }, []);
  useEffect(() => {
    if (request && strategies.some(strategy => strategy.id === request.strategyId)) setSelected(request.strategyId);
  }, [request?.id]);
  const attachedInputs = JSON.stringify(active?.inputs ?? {});
  useEffect(() => {
    controller.current?.abort(); setBusy(false); setResult(null); setError(null);
    setSource(active?.source ?? ''); setInputs(active?.inputs ?? {});
    if (active && hasHistory && request?.strategyId === active.id && processedRequest.current !== request.id) { processedRequest.current = request.id; void execute(active.source, active.inputs, strategyRuntime.settings(scope, symbol), 'chart'); }
  }, [active?.id, active?.source, attachedInputs, request?.id, hasHistory]);
  useEffect(() => { setSettings(strategyRuntime.settings(scope, symbol)); }, [scope, strategyRuntime]);
  useEffect(() => {
    if (!shared?.result || !active) return;
    resultSource.current = active.source; resultInputs.current = JSON.stringify(active.inputs);
    setResult(shared.result);
  }, [shared?.result, active?.id, active?.source, attachedInputs]);
  async function execute(nextSource = source, nextInputs = inputs, nextSettings = settings, trigger: 'chart' | 'manual' = 'manual') {
    if (!active) return;
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    setBusy(true); setError(null);
    try {
      const value = await strategyRuntime.run(scope, { source: nextSource, candles, symbol, interval, settings: nextSettings, inputs: nextInputs });
      if (abort.signal.aborted) return;
      resultSource.current = nextSource; resultInputs.current = JSON.stringify(nextInputs); setResult(value); setLimit(100); setTab('overview');
      if (trigger === 'chart' && request) recordFeatureEventOnce('backtest_completed', request.id, { trigger });
      else recordFeatureEvent('backtest_completed', { trigger });
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'Backtest failed.'); }
    finally { if (!abort.signal.aborted) setBusy(false); }
  }
  function runCurrent() {
    if (!active) return;
    try {
      assertSupportedStrategy(source);
      if (source !== active.source || JSON.stringify(inputs) !== JSON.stringify(active.inputs)) { onUpdate(active.id, source, inputs); void execute(source, inputs); }
      else void execute(active.source, inputs);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update chart strategy.'); }
  }
  function changeSource(next: string) { controller.current?.abort(); setBusy(false); setSource(next); setError(null); }
  function exportTrades() {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([backtestCsv(result)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'backtest-' + instrument(symbol).display + '-trades.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const stale = result && (resultSource.current !== source || JSON.stringify(result.settings) !== JSON.stringify(settings) || resultInputs.current !== JSON.stringify(inputs));
  return <div className="backtest-panel" data-testid="strategy-tester">
    <header className="backtest-header"><strong>Strategy Tester</strong><select aria-label="Backtest strategy" value={active?.id ?? ''} onChange={e => {
      const next = strategies.find(strategy => strategy.id === e.target.value);
      if (next) { setSelected(next.id); setInputs(next.inputs); changeSource(next.source); }
    }} disabled={!strategies.length}>{!strategies.length && <option value="">No strategies added</option>}{strategies.map(strategy => <option key={strategy.id} value={strategy.id}>{strategy.name}</option>)}</select>
      <div className="toolbar-spacer" />
      <IconButton icon={Plus} label="Add strategy to chart" disabled={locked} onClick={onAdd} />
      <IconButton icon={X} label="Remove selected strategy from chart" disabled={!active || locked} onClick={() => active && onRemove(active.id)} />
      <IconButton icon={Settings2} label="Backtest settings" onClick={() => setConfiguring(true)} />
      {busy || shared?.loading ? <button className="backtest-run" onClick={() => { controller.current?.abort(); strategyRuntime.cancel(scope); setBusy(false); }}><Square size={14} />Stop</button> : <button className="backtest-run" disabled={!active || !hasHistory} onClick={runCurrent}><Play size={14} />Run backtest</button>}
      <IconButton icon={Download} label="Export backtest trades" disabled={!result} onClick={exportTrades} />
      <IconButton icon={maximized ? Minimize : Maximize} label={maximized ? 'Restore strategy tester' : 'Maximize strategy tester'} onClick={onMaximize} />
      <IconButton icon={Minus} label="Close strategy tester" onClick={onClose} />
    </header>
    <div className="backtest-tabs" role="tablist" aria-label="Strategy Tester views">{(['overview', 'trades', 'source', 'properties'] as const).map((value, index, tabs) => <button role="tab" id={'backtest-tab-' + value} aria-selected={tab === value} aria-controls="backtest-view" tabIndex={tab === value ? 0 : -1} key={value} onClick={() => setTab(value)} onKeyDown={e => {
      const next = e.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length] : e.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length] : e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) : undefined;
      if (next) { e.preventDefault(); setTab(next); document.getElementById('backtest-tab-' + next)?.focus(); }
    }}>{({ overview: 'Overview', trades: 'List of trades', source: 'CustomScript source', properties: 'Properties' })[value]}</button>)}</div>
    <div className="backtest-history"><span>{symbol} · {candles.length.toLocaleString()} loaded candles</span><button disabled={historyLoading || busy} onClick={() => void onOlder()}>{historyLoading ? 'Loading history…' : 'Load older candles'}</button></div>
    {(error || shared?.error || historyError) && <p className="form-error backtest-error" role="alert">{error ?? shared?.error ?? historyError}</p>}
    {(busy || shared?.loading) && <p className="backtest-status" role="status">Running strategy on completed historical candles…</p>}
    {active && !hasHistory && <p className="backtest-status" role="status">Waiting for completed chart candles…</p>}
    {stale && <p className="backtest-status">Source or settings changed. Run again to update the results.</p>}
    <div className="backtest-view" id="backtest-view" role="tabpanel" aria-labelledby={'backtest-tab-' + tab}>
      {tab === 'overview' && (result ? <>
        <dl className="backtest-metrics">
          <div className="primary"><dt>Net profit</dt><dd className={result.netProfit < 0 ? 'paper-loss' : 'paper-profit'}>{money(result.netProfit)} <small>{result.currency}</small></dd></div>
          <div><dt>Total return</dt><dd>{money(result.totalReturn)}%</dd></div><div><dt>Max equity drawdown</dt><dd>{money(result.maxDrawdownPercent)}%</dd></div>
          <div><dt>Closed trades</dt><dd>{result.closedTrades}</dd></div><div><dt>Profitable trades</dt><dd>{money(result.winRate)}{result.winRate === null ? '' : '%'}</dd></div><div><dt>Profit factor</dt><dd>{result.profitFactorInfinite ? '∞' : money(result.profitFactor)}</dd></div>
        </dl><label className="backtest-benchmark"><input type="checkbox" checked={benchmark} onChange={e => setBenchmark(e.target.checked)} />Compare buy & hold</label>
        <EquityCurve result={result} benchmark={benchmark} />
        <p className="backtest-caption">{result.title} · {result.bars.toLocaleString()} completed bars · {date(result.from)} — {date(result.to)} · Equity {money(result.equity)} {result.currency} · Open P&L {money(result.openProfit)} · {result.openTrades} open trades · {result.pendingOrders} unfilled orders</p>
      </> : <div className="backtest-empty"><Play size={24} /><strong>{active ? 'Test a strategy on your chart’s history' : 'No strategies on this chart'}</strong><span>{active ? 'Select an added strategy, review the settings, then run a backtest.' : 'Add a CustomScript strategy to this chart. Only this chart’s strategies appear in the list.'}</span>{!active && <><button className="text-button" disabled={locked} onClick={onAddExample}>Add EMA strategy to chart</button><button className="text-button" disabled={locked} onClick={onAdd}>Browse open-source strategies</button><button className="text-button" disabled={locked} onClick={onEditor}>Open CustomScript Editor</button></>}</div>)}
      {tab === 'trades' && (result ? <><table className="backtest-table"><thead><tr><th>Trade</th><th>Side</th><th>Entry UTC</th><th>Exit UTC</th><th>Quantity</th><th>Entry price</th><th>Exit price</th><th>Net P&L ({result.currency})</th><th>Fees</th></tr></thead><tbody>{result.trades.slice(0, limit).map((trade, i) => <tr key={trade.id}><td>{i + 1} · {trade.status}</td><td>{trade.side}</td><td>{date(trade.entryTime)}</td><td>{trade.exitTime === null ? 'Open' : date(trade.exitTime)}</td><td>{trade.quantity.toLocaleString('en-US', { maximumFractionDigits: 8 })}</td><td>{money(trade.entryPrice)}</td><td>{money(trade.exitPrice)}</td><td className={trade.profit !== null && trade.profit < 0 ? 'paper-loss' : 'paper-profit'}>{money(trade.profit)}</td><td>{money(trade.commission)}</td></tr>)}</tbody></table>{!result.trades.length && <p className="backtest-caption">No trades were generated in this date range.</p>}{result.trades.length > limit && <button className="text-button" onClick={() => setLimit(n => n + 100)}>Show more trades</button>}</> : <div className="backtest-empty">Run a backtest to view simulated fills.</div>)}
      {tab === 'source' && (active ? <div className="backtest-source"><label htmlFor="backtest-source">CustomScript strategy source · {active.name}</label><textarea id="backtest-source" aria-label="CustomScript strategy source" value={source} readOnly={locked} spellCheck={false} maxLength={20000} onChange={e => changeSource(e.target.value)} /><p>Run backtest applies source and input changes to this chart’s strategy. Strategy Tester never sends exchange orders.</p></div> : <div className="backtest-empty">Add a strategy to the chart to view its source.</div>)}
      {tab === 'properties' && <div className="backtest-properties"><dl><dt>Initial capital</dt><dd>{money(settings.initialCapital)} {quoteCurrency}</dd><dt>Order size</dt><dd>{settings.quantity} {settings.quantityType === 'fixed' ? 'units' : '% of equity'}</dd><dt>Commission per fill</dt><dd>{settings.commissionPercent}%</dd><dt>Slippage</dt><dd>{settings.slippageTicks} ticks × {settings.tickSize}</dd><dt>Contract point value</dt><dd>{settings.pointValue}</dd><dt>Pyramiding</dt><dd>{settings.pyramiding}</dd><dt>Margin</dt><dd>100% · no borrowed capital</dd><dt>Market fill timing</dt><dd>Next available bar open</dd><dt>History model</dt><dd>Standard exchange OHLC candles · no Bar Magnifier</dd></dl><p>Settings override the strategy declaration’s capital, fees, slippage and default sizing. Explicit quantities in strategy orders take precedence. Price-based chart styles use the original exchange candles.</p><p>Open trades remain open at the end of the selected history. Commission is included in reported trade P&L. Short trades are broker simulations.</p></div>}
    </div>
    {configuring && <Modal title="Backtest settings" onClose={() => setConfiguring(false)}><form className="form-body backtest-settings" onSubmit={e => { e.preventDefault(); setConfiguring(false); }}>
      <label>Initial capital ({quoteCurrency})<input aria-label="Backtest initial capital" type="number" min="1" max="1000000000000" value={settings.initialCapital} onChange={e => setSettings(s => ({ ...s, initialCapital: Number(e.target.value) }))} /></label>
      <label>Order sizing<select aria-label="Backtest order sizing" value={settings.quantityType} onChange={e => setSettings(s => ({ ...s, quantityType: e.target.value as BacktestSettings['quantityType'] }))}><option value="percent_of_equity">Percent of equity</option><option value="fixed">Fixed quantity</option></select></label>
      <label>Order size<input aria-label="Backtest order size" type="number" min="0.00000001" step="any" value={settings.quantity} onChange={e => setSettings(s => ({ ...s, quantity: Number(e.target.value) }))} /></label>
      <label>Commission (%)<input aria-label="Backtest commission" type="number" min="0" max="10" step="0.01" value={settings.commissionPercent} onChange={e => setSettings(s => ({ ...s, commissionPercent: Number(e.target.value) }))} /></label>
      <label>Slippage (ticks)<input aria-label="Backtest slippage" type="number" min="0" max="10000" step="1" value={settings.slippageTicks} onChange={e => setSettings(s => ({ ...s, slippageTicks: Number(e.target.value) }))} /></label>
      <label>Tick size<input aria-label="Backtest tick size" type="number" min="0.000000000001" step="any" value={settings.tickSize} onChange={e => setSettings(s => ({ ...s, tickSize: Number(e.target.value) }))} /></label>
      <label>Contract point value<input aria-label="Backtest point value" type="number" min="0.000000000001" step="any" value={settings.pointValue} onChange={e => setSettings(s => ({ ...s, pointValue: Number(e.target.value) }))} /></label>
      <label>Pyramiding<input aria-label="Backtest pyramiding" type="number" min="1" max="20" step="1" value={settings.pyramiding} onChange={e => setSettings(s => ({ ...s, pyramiding: Number(e.target.value) }))} /></label>
      <label>From (UTC)<input aria-label="Backtest start date" type="datetime-local" value={localDate(settings.from)} onChange={e => setSettings(s => ({ ...s, from: e.target.value ? Date.parse(e.target.value + 'Z') / 1000 : undefined }))} /></label>
      <label>To (UTC)<input aria-label="Backtest end date" type="datetime-local" value={localDate(settings.to)} onChange={e => setSettings(s => ({ ...s, to: e.target.value ? Date.parse(e.target.value + 'Z') / 1000 : undefined }))} /></label>
      {!!result?.inputs.length && <fieldset><legend>Strategy inputs</legend>{result.inputs.map(input => <label key={input.id}>{input.title}{input.type === 'bool' ? <input aria-label={input.title} type="checkbox" checked={Boolean(inputs[input.id] ?? input.defval)} onChange={e => setInputs(s => ({ ...s, [input.id]: e.target.checked }))} /> : <input aria-label={input.title} type={typeof input.defval === 'number' ? 'number' : 'text'} step="any" value={String(inputs[input.id] ?? input.defval ?? '')} onChange={e => setInputs(s => ({ ...s, [input.id]: typeof input.defval === 'number' ? Number(e.target.value) : e.target.value }))} />}</label>)}</fieldset>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setSettings(defaultBacktestSettings(symbol)); setInputs({}); }}>Reset settings</button><button className="primary-button">Apply</button></div>
    </form></Modal>}
  </div>;
}
