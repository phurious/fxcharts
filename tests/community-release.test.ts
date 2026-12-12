import { describe, expect, it } from 'vitest';
import { productCatalog } from '../src/lib/ai-catalog';
import { PUBLIC_PAGES, pageMarkdown } from '../src/lib/public-content';
import { DEFAULT_STRATEGY_SOURCE, defaultBacktestSettings, runBacktest } from '../src/lib/backtest';

describe('FirstChartView Community', () => {
  it('documents a self-hosted, crypto-only public scope', () => {
    expect(productCatalog.license).toBe('Apache-2.0');
    expect(productCatalog.capabilities.cryptoCharts).toContain('crypto');
    expect(productCatalog.limitations.join(' ' ).toLowerCase()).toContain('no broker');
    expect(PUBLIC_PAGES.map(page => page.path)).toContain('/docs/data-sources');
    expect(pageMarkdown(PUBLIC_PAGES[0])).toContain('FirstChartView Community');
  });

  it('runs the dependency-free built-in EMA backtest', async () => {
    const candles = Array.from({ length: 50 }, (_, index) => {
      const close = 100 + Math.sin(index / 3) * 4 + index * 0.2;
      return { time: 1_700_000_000 + index * 900, open: close - 0.5, high: close + 1, low: close - 1, close, volume: 10 };
    });
    const result = await runBacktest(DEFAULT_STRATEGY_SOURCE, candles, 'binance:BTC/USDT', '15', defaultBacktestSettings('binance:BTC/USDT'));
    expect(result.title).toBe('EMA crossover (built-in)');
    expect(result.equityCurve).toHaveLength(candles.length);
  });
});
