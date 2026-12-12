'use client';
import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Columns3, Download, Eye, EyeOff, Maximize, Minimize, Minus, Pencil, Plus, RotateCcw, Wallet, X } from 'lucide-react';
import { formatInstrumentPrice, instrument } from '@/lib/instruments';
import { canPaperTrade, executePaperOrder, paperAccountCurrency } from '@/lib/paper';
import { PAPER_STARTING_BALANCE, paperAccountMetrics } from '@/lib/paper-account';
import type { FeedMode, PaperAccount, Quote } from '@/lib/types';
import { IconButton, InstrumentIcon } from './ui';

type PaperProps = { account: PaperAccount; quotes: Quote[]; symbol: string; mode: FeedMode; disabled: boolean; onChange: (value: PaperAccount) => void; notify: (message: string) => void; executionTime?: number };
const tabs = ['Positions', 'Orders', 'Order history', 'Balance history', 'Activity log', 'Trade history', 'Analytics'] as const;
type Tab = typeof tabs[number];
const columns = ['Side', 'Quantity', 'Avg fill price', 'Take profit', 'Stop loss', 'Last price', 'Unrealized PnL', 'Unrealized PnL %'] as const;
const money = (value: number | null) => value === null ? '—' : value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 6 });
const signClass = (value: number | null) => value === null || value === 0 ? '' : value > 0 ? 'paper-profit' : 'paper-loss';
const date = (time: number) => new Date(time).toLocaleString();
const symbolLabel = (symbol: string) => { const item = instrument(symbol); return (item.venueCode ? item.venueCode + ':' : '') + (item.display ?? symbol); };

export function PaperTrading({ account, quotes, symbol, mode, disabled, onChange, notify, onTrade, onSelect, onCollapse, onMaximize, maximized, executionTime }: PaperProps & {
  onTrade: (symbol: string, side: 'buy' | 'sell', quantity?: number) => void; onSelect: (symbol: string) => void; onCollapse: () => void; onMaximize: () => void; maximized: boolean;
}) {
  const [tab, setTab] = useState<Tab>('Positions');
  const [hidden, setHidden] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState<readonly string[]>(columns);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const metrics = paperAccountMetrics(account, quotes);
  const currency = paperAccountCurrency(account, symbol);
  const display = (value: number | null) => hidden ? '••••••' : money(value);
  const selected = instrument(symbol);
  const accountLabel = mode === 'demo' ? 'Sample paper account' : (selected.exchange ?? (selected.deltaSymbol ? 'Delta India' : 'Kraken')) + ' paper account';
  const signed = (value: number | null) => hidden ? '••••••' : (value !== null && value > 0 ? '+' : '') + money(value);
  function closePosition(position: typeof metrics.positions[number]) {
    if (disabled || position.price === null) { setError('Wait for a fresh quote before closing this paper position.'); return; }
    if (!window.confirm('Close your ' + quantity(position.quantity) + ' ' + instrument(position.symbol).short + ' paper position at market?')) return;
    try {
      onChange(executePaperOrder(account, position.symbol, 'sell', position.quantity, position.price, mode, executionTime));
      setError(null); notify('Closed paper position: ' + (instrument(position.symbol).display ?? position.symbol));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not close position.'); }
  }
  function exportRows() {
    const headers = tab === 'Positions' ? ['Symbol', ...columns] : ['Time', 'Symbol', 'Side', 'Quantity', 'Fill price', 'Cash change', 'Cash balance'];
    const rows = tab === 'Positions' ? metrics.positions.map(p => [p.symbol, 'Long', p.quantity, p.average, '', '', p.price, p.pnl, p.pnlPercent]) : metrics.history.map(o => [new Date(o.time).toISOString(), o.symbol, o.side, o.quantity, o.price, o.change, o.cash]);
    const cell = (value: unknown) => '"' + String(value ?? '').replaceAll('"', '""') + '"';
    const csv = [[...headers, 'Currency'], ...rows.map(row => [...row, currency])].map(row => row.map(cell).join(',')).join(String.fromCharCode(10));
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'paper-' + tab.toLowerCase().replaceAll(' ', '-') + '.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const orderTable = (activity = false) => <table className="paper-account-table order-history"><caption className="sr-only">{tab} from recorded paper fills</caption><thead><tr><th>Time</th><th>Symbol</th><th>{activity ? 'Activity' : 'Side'}</th><th>Quantity</th><th>Fill price</th><th>{activity ? 'Status' : 'Value'}</th></tr></thead><tbody>{account.orders.map(o => <tr key={o.id}><td>{date(o.time)}</td><td><button className="paper-symbol-chip" onClick={() => onSelect(o.symbol)}>{symbolLabel(o.symbol)}</button></td><td className={o.side === 'buy' ? 'paper-long' : 'paper-short'}>{activity ? (o.side === 'buy' ? 'Buy' : 'Sell') + ' order filled' : o.side === 'buy' ? 'Buy' : 'Sell'}</td><td>{quantity(o.quantity)}</td><td>{formatInstrumentPrice(o.symbol, o.price)}</td><td>{activity ? 'Filled' : display(o.price * o.quantity) + ' ' + currency}</td></tr>)}</tbody></table>;
  return <div className="paper-panel paper-account-panel" data-testid="paper-account-panel">
    <header className="paper-account-header">
      <details className="paper-provider-menu" onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false; }}>
        <summary><span className="paper-provider-mark"><Wallet size={19} /><i /></span>{executionTime ? 'Replay Trading' : 'Paper Trading'}<ChevronDown size={16} /></summary>
        <div className="paper-menu-content"><strong>Paper Trading</strong><span>Simulated execution · USD, USDT and USDC spot markets</span></div>
      </details>
      <div className="paper-panel-actions"><button className="paper-new-order" onClick={() => onTrade(symbol, 'buy')}><Plus size={16} />Trade</button><IconButton icon={Minus} label="Minimize trading panel" onClick={onCollapse} /><IconButton icon={maximized ? Minimize : Maximize} label={maximized ? 'Restore trading panel' : 'Maximize trading panel'} onClick={onMaximize} /></div>
    </header>
    <div className="paper-account-body">
      <div className="paper-summary paper-account-summary" aria-label={accountLabel}>
        <details ref={accountMenu} className="paper-account-menu" onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false; }}>
          <summary><span>Paper account</span><strong>{display(metrics.balance)} <small>{currency}</small></strong><ChevronDown size={17} /></summary>
          <div className="paper-menu-content"><strong>{accountLabel}</strong><span>Available cash {display(account.cash)} {currency}</span><button onClick={() => { if (accountMenu.current) accountMenu.current.open = false; if (window.confirm('Reset the ' + currency + ' paper account to 100,000 and clear all positions and orders?')) onChange({ cash: PAPER_STARTING_BALANCE, holdings: {}, orders: [], currency }); }}><RotateCcw size={15} />Reset account</button></div>
        </details>
        <dl className="paper-account-metrics">
          <div><dt title="UTC days with fills in the retained paper ledger">Trading days</dt><dd>{metrics.tradingDays}</dd></div>
          <div><dt>Unrealized PnL</dt><dd className={hidden ? '' : signClass(metrics.unrealized)}>{signed(metrics.unrealized)}</dd></div>
          <div><dt>Realized PnL</dt><dd className={hidden ? '' : signClass(metrics.realized)}>{signed(metrics.realized)}</dd></div>
          <div><dt>Equity</dt><dd>{display(metrics.equity)}</dd></div>
          <div><dt title="Margin is not used by this cash-only paper account">Account margin</dt><dd>—</dd></div>
        </dl>
        <IconButton icon={hidden ? Eye : EyeOff} label={hidden ? 'Show account values' : 'Hide account values'} onClick={() => setHidden(value => !value)} />
      </div>
      <div className="paper-account-toolbar">
        <div className="paper-account-tabs" role="tablist" aria-label="Paper account views">{tabs.map((name, index) => <button key={name} role="tab" id={id + '-tab-' + index} aria-selected={tab === name} aria-controls={id + '-view'} tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)} onKeyDown={e => { let next = index; if (e.key === 'ArrowRight') next = (index + 1) % tabs.length; else if (e.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length; else if (e.key === 'Home') next = 0; else if (e.key === 'End') next = tabs.length - 1; else return; e.preventDefault(); setTab(tabs[next]); document.getElementById(id + '-tab-' + next)?.focus(); }}>{name}{name === 'Positions' && metrics.positions.length > 0 && <span>{metrics.positions.length}</span>}</button>)}</div>
        <IconButton icon={Download} label="Export paper account data" disabled={hidden || tab === 'Orders' || tab === 'Analytics'} onClick={exportRows} />
      </div>
      {error && <p className="form-error paper-account-error" role="alert">{error}</p>}
      <div className={'paper-account-view ' + (tab === 'Positions' ? 'positions' : '')} role="tabpanel" id={id + '-view'} aria-labelledby={id + '-tab-' + tabs.indexOf(tab)} tabIndex={0}>
        {tab === 'Positions' && <div className="paper-table-scroll"><table className="paper-account-table"><caption className="sr-only">Open paper positions</caption><thead><tr><th>Symbol</th>{columns.filter(c => visibleColumns.includes(c)).map(c => <th key={c}>{c}</th>)}<th className="paper-row-actions"><details className="paper-columns" onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false; }}><summary aria-label="Position columns" title="Position columns"><Columns3 size={19} /></summary><div className="paper-menu-content">{columns.map(c => <label key={c}><input type="checkbox" checked={visibleColumns.includes(c)} onChange={e => setVisibleColumns(current => e.target.checked ? [...current, c] : current.filter(value => value !== c))} />{c}</label>)}</div></details></th></tr></thead><tbody>{metrics.positions.map(p => {
          const cells: Record<typeof columns[number], ReactNode> = { Side: <span className="paper-long">Long</span>, Quantity: quantity(p.quantity), 'Avg fill price': formatInstrumentPrice(p.symbol, p.average), 'Take profit': <span title="Take profit is unavailable for cash-only paper positions">—</span>, 'Stop loss': <span title="Stop loss is unavailable for cash-only paper positions">—</span>, 'Last price': p.price === null ? '—' : formatInstrumentPrice(p.symbol, p.price), 'Unrealized PnL': <span className={hidden ? '' : signClass(p.pnl)}>{signed(p.pnl)}{p.pnl !== null && !hidden && <small> {currency}</small>}</span>, 'Unrealized PnL %': <span className={hidden ? '' : signClass(p.pnlPercent)}>{signed(p.pnlPercent)}{p.pnlPercent !== null && !hidden ? '%' : ''}</span> };
          return <tr key={p.symbol}><td><div className="paper-position-symbol"><InstrumentIcon symbol={p.symbol} tiny /><button className="paper-symbol-chip" onClick={() => onSelect(p.symbol)}>{symbolLabel(p.symbol)}</button></div></td>{columns.filter(c => visibleColumns.includes(c)).map(c => <td key={c}>{cells[c]}</td>)}<td className="paper-row-actions"><IconButton icon={Pencil} label={'Manage paper position ' + p.symbol} onClick={() => onTrade(p.symbol, 'sell', p.quantity)} /><IconButton icon={X} label={'Close paper position ' + p.symbol} disabled={disabled || p.price === null} onClick={() => closePosition(p)} /></td></tr>;
        })}</tbody></table>{!metrics.positions.length && <div className="paper-account-empty"><Wallet size={25} /><strong>No open positions</strong><span>Your paper positions will appear here after an order fills.</span><button onClick={() => onTrade(symbol, 'buy')}>Place a paper order</button></div>}</div>}
        {tab === 'Orders' && <div className="paper-account-empty"><strong>No pending orders</strong><span>Paper market orders fill immediately. View completed fills in Order history.</span></div>}
        {['Order history', 'Trade history', 'Activity log'].includes(tab) && (account.orders.length ? <div className="paper-table-scroll">{orderTable(tab === 'Activity log')}</div> : <div className="paper-account-empty"><strong>{tab === 'Activity log' ? 'No activity yet' : 'No fills yet'}</strong><span>Your recorded paper orders will appear here.</span></div>)}
        {tab === 'Balance history' && (metrics.history.length ? <div className="paper-table-scroll"><table className="paper-account-table"><caption className="sr-only">Cash changes from recorded paper fills</caption><thead><tr><th>Time</th><th>Symbol</th><th>Cash change</th><th>Cash balance</th></tr></thead><tbody>{metrics.history.map(o => <tr key={o.id}><td>{date(o.time)}</td><td>{symbolLabel(o.symbol)}</td><td>{signed(o.change)} {currency}</td><td>{display(o.cash)} {currency}</td></tr>)}</tbody></table></div> : <div className="paper-account-empty"><strong>No balance changes</strong><span>Cash movements will appear here after a paper fill.</span></div>)}
        {tab === 'Analytics' && <div className="paper-analytics"><dl><div><dt>Recorded fills</dt><dd>{account.orders.length}</dd></div><div><dt>Buy fills</dt><dd>{account.orders.filter(o => o.side === 'buy').length}</dd></div><div><dt>Sell fills</dt><dd>{account.orders.filter(o => o.side === 'sell').length}</dd></div><div><dt>Traded value</dt><dd>{display(account.orders.reduce((sum, o) => sum + o.price * o.quantity, 0))} {currency}</dd></div><div><dt>Realized PnL</dt><dd className={hidden ? '' : signClass(metrics.realized)}>{signed(metrics.realized)} {currency}</dd></div></dl><p>Based on recorded paper fills. Market fills use no fees or slippage.</p></div>}
      </div>
    </div>
  </div>;
}

export function PaperOrderTicket({ account, quotes, symbol, mode, disabled, onChange, notify, onClose, orderSide, initialQuantity, executionTime }: PaperProps & { onClose: () => void; orderSide: 'buy' | 'sell'; initialQuantity?: number }) {
  const [amount, setAmount] = useState(String(initialQuantity ?? 0.1));
  const [error, setError] = useState<string | null>(null);
  const quote = quotes.find(q => q.symbol === symbol);
  const selected = instrument(symbol);
  const supported = canPaperTrade(account, symbol);
  const currency = paperAccountCurrency(account, symbol);
  function order(side: 'buy' | 'sell') {
    try {
      if (disabled || !quote?.price) throw new Error('Wait for the current candle or a fresh market quote before placing an order.');
      onChange(executePaperOrder(account, symbol, side, Number(amount), quote.price, mode, executionTime));
      setError(null); notify('Paper ' + side + ': ' + amount + ' ' + selected.short + ' at ' + formatInstrumentPrice(symbol, quote.price) + ' ' + currency);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Order failed.'); }
  }
  return <div className="paper-order-ticket">
    <header className="paper-ticket-header"><InstrumentIcon symbol={symbol} tiny /><strong>{selected.display ?? symbol}</strong><IconButton icon={X} label="Close paper order ticket" onClick={onClose} /></header>
    <div className="paper-ticket-account"><Wallet size={16} />{executionTime ? 'Replay Trading' : 'Paper Trading'}<span>{currency}</span></div>
    <div className="paper-ticket-mark"><span>Last price</span><strong>{quote?.price ? formatInstrumentPrice(symbol, quote.price) : '—'}</strong></div>
    <form onSubmit={e => { e.preventDefault(); order(orderSide); }}><label>Quantity ({selected.short})<input aria-label="Paper order quantity" name="paper-quantity" type="number" inputMode="decimal" min="0.000001" step="any" value={amount} aria-invalid={!!error} aria-describedby={error ? 'paper-ticket-error' : 'paper-ticket-helper'} onChange={e => setAmount(e.target.value)} /></label>
      <dl><div><dt>Order value</dt><dd>{quote?.price ? money(Number(amount) * quote.price || 0) : '—'} {currency}</dd></div><div><dt>Available cash</dt><dd>{money(account.cash)} {currency}</dd></div></dl>
      <p id="paper-ticket-helper">{supported ? 'Market order · simulated fill · no fees or slippage' : 'Choose a USD, USDT or USDC spot listing matching this account, or reset the account to change its currency.'}</p>
      <div className="paper-ticket-actions"><button type="button" className="sell-button" disabled={disabled || !quote?.price || !supported} onClick={() => order('sell')}>Sell / Market</button><button type="button" className="buy-button" disabled={disabled || !quote?.price || !supported} onClick={() => order('buy')}>Buy / Market</button></div>
      {error && <p className="form-error" id="paper-ticket-error" role="alert">{error}</p>}
    </form>
  </div>;
}
