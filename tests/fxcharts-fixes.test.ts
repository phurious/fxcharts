import { describe, expect, it, vi } from 'vitest';
import { randomId } from '../src/lib/uuid';
import { adapterCatalogs, groupMarketResults, searchLocalCatalog } from '../src/lib/symbol-catalog';
import { parseCustomScriptInstances } from '../src/lib/customScript';
import { DEFAULT_WORKSPACE } from '../src/lib/instruments';
import { parseWorkspace } from '../src/lib/validation';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('HTTP-safe UUID generator', () => {
  it('returns RFC 4122 v4 UUIDs with native crypto.randomUUID', () => {
    const a = randomId();
    const b = randomId();
    expect(a).toMatch(UUID_V4);
    expect(b).toMatch(UUID_V4);
    expect(a).not.toBe(b);
  });

  it('falls back to crypto.getRandomValues when crypto.randomUUID is unavailable (plain HTTP)', () => {
    const original = globalThis.crypto;
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => original.getRandomValues(arr),
    });
    try {
      const a = randomId();
      const b = randomId();
      expect(a).toMatch(UUID_V4);
      expect(b).toMatch(UUID_V4);
      expect(a).not.toBe(b);
    } finally {
      vi.stubGlobal('crypto', original);
    }
  });
});

describe('Oanda & Backtest symbol catalog', () => {
  it('includes all 12 Oanda pairs and Backtest EUR/USD with full intervals and ungrouped rows', () => {
    const catalogs = adapterCatalogs(1_700_000_000_000);
    expect(catalogs.oanda.markets).toHaveLength(12);
    expect(catalogs.backtest.markets).toHaveLength(1);

    const eurusd = catalogs.oanda.markets.find(m => m.key === 'oanda:EUR/USD')!;
    expect(eurusd.intervals).toContain('30');
    expect(eurusd.intervals).toContain('10080');
    expect(eurusd.intervals).toContain('1M');
    expect(eurusd.pricePrecision).toBe(5);

    const allForex = searchLocalCatalog(catalogs, '', 'all', 'all');
    expect(allForex).toHaveLength(13);
    expect(groupMarketResults(allForex)).toHaveLength(13);

    const oandaOnly = searchLocalCatalog(catalogs, 'oanda', 'all', 'all');
    expect(oandaOnly).toHaveLength(12);
    expect(oandaOnly.every(m => m.provider === 'oanda')).toBe(true);

    const eurusdHits = searchLocalCatalog(catalogs, 'EURUSD', 'all', 'all');
    expect(eurusdHits.map(m => m.key)).toEqual(['oanda:EUR/USD', 'backtest:EUR/USD']);
  });
});

describe('Charts.Web indicator instance validation', () => {
  it('allows adding >5 indicators on plain-HTTP UUIDs and retains per-instance style/color', () => {
    const original = globalThis.crypto;
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => original.getRandomValues(arr),
    });
    try {
      const builtins = ['ema', 'acceleration', 'adx', 'atr', 'bollinger', 'cci', 'macd', 'rsi'];
      const raw = builtins.map((id, idx) => ({
        id: randomId(),
        scriptId: id,
        name: id.toUpperCase(),
        source: id,
        inputs: {},
        ...(idx === 0 ? { color: '#ff00aa', style: { p_0: { color: '#00ffcc', lineWidth: 2 } } } : {}),
      }));
      const parsed = parseCustomScriptInstances(raw);
      expect(parsed).toHaveLength(8);
      expect(parsed[0].color).toBe('#ff00aa');
      expect(parsed[0].style?.p_0).toEqual({ color: '#00ffcc', lineWidth: 2 });

      const ws = parseWorkspace({
        ...DEFAULT_WORKSPACE,
        symbol: 'oanda:EUR/USD',
        theme: 'dark',
        indicatorStyles: { EMA: { color: '#123456' } },
        customIndicators: parsed,
      });
      expect(ws.symbol).toBe('oanda:EUR/USD');
      expect(ws.theme).toBe('dark');
      expect(ws.indicatorStyles?.EMA?.color).toBe('#123456');
      expect(ws.customIndicators).toHaveLength(8);
    } finally {
      vi.stubGlobal('crypto', original);
    }
  });
});
