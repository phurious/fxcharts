import { formatInstrumentPrice } from './instruments';

export type PriceTick = { source: string; symbol: string; price?: number; display: string; previous?: string; direction: 'up' | 'down' | 'flat'; sequence: number };
export function nextPriceTick(previous: PriceTick | null, symbol: string, price: number | undefined, source: string): PriceTick {
  const available = price !== undefined && Number.isFinite(price) && price >= 0;
  const display = available ? formatInstrumentPrice(symbol, price) : '—';
  // A new feed/account/row starts with a baseline, not a fictitious price tick.
  if (!previous || previous.source !== source || previous.symbol !== symbol) return { source, symbol, price: available ? price : undefined, display, direction: 'flat', sequence: 0 };
  // Preserve the last known tick across temporary missing quotes and identical
  // displayed prices. Below-precision updates must not produce false flashes.
  if (!available || previous.display === display) return previous;
  if (previous.price === undefined) return { source, symbol, price, display, direction: 'flat', sequence: 0 };
  return { source, symbol, price, display, previous: previous.display, direction: price! > previous.price ? 'up' : 'down', sequence: previous.sequence + 1 };
}
