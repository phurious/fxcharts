import proof from './strategy-proof.json';
export const STRATEGY_PROOF_NOTE = 'Recorded simulation using real Binance candles on 11 December 2026. This is a fixed historical example, not a live result. Your current chart can load a different period. Match the dates, inputs and settings before comparing; the result does not predict returns.';
const utc = (time: number) => new Date(time * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
export function strategyProofRows(slug: string): [string, string][] {
  const result = proof.examples.find(example => example.slug === slug);
  if (!result) return [];
  const trade = result.losingTrade;
  return [
    ['Market and interval', 'Binance BTC/USDT spot · 15 minutes'],
    ['Completed candle sample', utc(proof.from) + ' to ' + utc(proof.to)],
    ['Completed candles', String(result.bars)],
    ['Capital and order size', '100,000 USDT · 10% of equity'],
    ['Commission and slippage', '0.1% · one tick (' + proof.settings.tickSize + ')'],
    ['Closed simulated trades', String(result.closedTrades)],
    ['Simulated net profit', result.netProfit.toFixed(2) + ' USDT'],
    ['Total simulated commission', result.totalCommission.toFixed(2) + ' USDT'],
    ['Example losing entry', utc(trade.entryTime) + ' · ' + trade.entryPrice.toFixed(2) + ' USDT'],
    ['Example losing exit', utc(trade.exitTime) + ' · ' + trade.exitPrice.toFixed(2) + ' USDT'],
    ['Reported trade P&L', trade.profit.toFixed(2) + ' USDT'],
  ];
}
