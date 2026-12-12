'use client';
import { memo, useState } from 'react';
import { nextPriceTick } from '@/lib/price-ticks';

export const WatchlistPrice = memo(function WatchlistPrice({ symbol, price, source }: { symbol: string; price?: number; source: string }) {
  const [tick, setTick] = useState(() => nextPriceTick(null, symbol, price, source));
  const next = nextPriceTick(tick, symbol, price, source);
  // Update this component's derived state before its children paint: the new
  // number and its tick color appear together, never one frame apart.
  if (next !== tick) setTick(next);
  const available = price !== undefined && Number.isFinite(price) && price >= 0;
  const description = !available ? 'Waiting for a quote' : next.direction === 'flat' ? `Last price ${next.display}` : `Last price ${next.display}, ${next.direction === 'up' ? 'rose' : 'fell'} from ${next.previous} on the latest price move`;
  return <span key={`${source}:${next.sequence}`} className={`watchlist-last ${next.sequence ? `tick-${next.direction}` : ''}`} data-testid={`watchlist-price-${symbol}`} data-tick-direction={next.direction} data-tick-sequence={next.sequence} data-price-available={available} title={description} aria-label={description}>{available ? next.display : '—'}</span>;
});
