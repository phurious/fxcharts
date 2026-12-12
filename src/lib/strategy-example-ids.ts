export const ORIGINAL_STRATEGY_SLUGS = ['ema-crossover', 'rsi-mean-reversion', 'bollinger-re-entry', 'donchian-breakout', 'ema-atr-exits'] as const;
export type StrategyExampleSlug = typeof ORIGINAL_STRATEGY_SLUGS[number];
export function strategyChartHref(slug: string) {
  return '/?' + new URLSearchParams({ symbol: 'binance:BTC/USDT', interval: '15', addStrategy: slug });
}
