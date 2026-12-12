import { instrument } from './instruments';

export function historyMarketKey(symbol: string) {
  const item = instrument(symbol);
  if (item.market) return item.market.key;
  if (item.deltaSymbol) return 'delta-india:' + item.short + '/USD:USD';
  if (item.pair) return 'kraken:' + item.short + '/USD';
  throw new Error('Historical exchange data is available for live crypto markets.');
}
