import type { PaperAccount, Quote } from './types';

export const PAPER_STARTING_BALANCE = 100000;

/** Values from the existing cash-only paper ledger; missing marks stay unknown. */
export function paperAccountMetrics(account: PaperAccount, quotes: Quote[]) {
  const marks = new Map(quotes.filter(q => Number.isFinite(q.price) && q.price > 0).map(q => [q.symbol, q.price]));
  const positions = Object.entries(account.holdings).map(([symbol, holding]) => {
    const price = marks.get(symbol) ?? null;
    const pnl = price === null ? null : (price - holding.average) * holding.quantity;
    return { symbol, ...holding, price, pnl, pnlPercent: pnl === null || !holding.average ? null : pnl / (holding.average * holding.quantity) * 100 };
  });
  const costBasis = positions.reduce((sum, p) => sum + p.average * p.quantity, 0);
  const balance = account.cash + costBasis;
  const unrealized = positions.some(p => p.pnl === null) ? null : positions.reduce((sum, p) => sum + p.pnl!, 0);
  const equity = unrealized === null ? null : balance + unrealized;
  const tradingDays = new Set(account.orders.map(o => new Date(o.time).toISOString().slice(0, 10))).size;
  // Cash history is reconstructible even when the retained order tape is bounded.
  const cashDelta = (side: string, qty: number, price: number) => (side === 'buy' ? -1 : 1) * qty * price;
  let cash = account.cash - account.orders.reduce((sum, o) => sum + cashDelta(o.side, o.quantity, o.price), 0);
  const history = [...account.orders].reverse().map(o => {
    const change = cashDelta(o.side, o.quantity, o.price);
    cash += change;
    return { ...o, change, cash };
  }).reverse();
  return { positions, balance, unrealized, equity, realized: balance - PAPER_STARTING_BALANCE, tradingDays, history };
}
