import type { FeedMode, PaperAccount, PaperCurrency } from './types';
import { instrument } from './instruments';
import { randomId } from './uuid';

export function paperMarketCurrency(symbol: string): PaperCurrency | null {
  const selected = instrument(symbol);
  if (selected.deltaSymbol || selected.market && selected.market.type !== 'spot') return null;
  const quote = selected.quoteCurrency ?? 'USD';
  return ['USD', 'USDT', 'USDC'].includes(quote) ? quote as PaperCurrency : null;
}
export function paperAccountCurrency(account: PaperAccount, symbol?: string): PaperCurrency {
  if (!account.orders.length && !Object.keys(account.holdings).length && symbol) return paperMarketCurrency(symbol) ?? account.currency ?? 'USD';
  return account.currency ?? 'USD';
}
export function canPaperTrade(account: PaperAccount, symbol: string) {
  const currency = paperMarketCurrency(symbol);
  return currency !== null && currency === paperAccountCurrency(account, symbol);
}

export function executePaperOrder(account: PaperAccount, symbol: string, side: 'buy' | 'sell', quantity: number, price: number, mode: FeedMode, now = Date.now()): PaperAccount {
  const currency = paperMarketCurrency(symbol);
  if (!currency) throw new Error('Paper trading supports USD, USDT and USDC spot markets. Use Strategy Tester for simulated contract strategies.');
  if (!canPaperTrade(account, symbol)) throw new Error('This paper account uses ' + paperAccountCurrency(account) + '. Choose a matching spot pair or reset the paper account for ' + currency + '.');
  if (!['buy', 'sell'].includes(side)) throw new Error('Invalid order side');
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price <= 0) throw new Error('Enter a positive quantity and valid price');
  const existing = account.holdings[symbol] ?? { quantity: 0, average: 0 };
  const cost = quantity * price;
  if (side === 'buy' && cost > account.cash + 1e-8) throw new Error('Insufficient paper funds');
  if (side === 'sell' && quantity > existing.quantity + 1e-10) throw new Error('Cannot sell more than your position');
  const newQuantity = existing.quantity + (side === 'buy' ? quantity : -quantity);
  const average = side === 'buy' ? (existing.quantity * existing.average + cost) / newQuantity : existing.average;
  const holdings = { ...account.holdings };
  if (newQuantity <= 1e-10) delete holdings[symbol]; else holdings[symbol] = { quantity: newQuantity, average };
  return {
    ...(currency === 'USD' && account.currency === undefined ? {} : { currency }),
    cash: Math.max(0, account.cash + (side === 'buy' ? -cost : cost)), holdings,
    orders: [{ id: randomId(), symbol, side, quantity, price, time: now, mode }, ...account.orders].slice(0, 200),
  };
}
