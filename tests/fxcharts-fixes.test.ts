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
    expect(eurusd.intervals).toContain('1');
    expect(eurusd.intervals).toContain('3');
    expect(eurusd.intervals).toContain('30');
    expect(eurusd.intervals).toContain('45');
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

describe('Oanda real-time v20 pricing stream & forming candle fusion', () => {
  it('retains the live forming candle (complete: false) and streams 4+ ticks/sec into quotes and candles', async () => {
    const { PROVIDERS } = await import('../src/lib/markets');
    const oandaProvider = PROVIDERS.find(p => p.id === 'oanda')!;
    expect(oandaProvider.streamCandles).toBe(true);
    expect(oandaProvider.streamQuotes).toBe(true);

    const originalFetch = globalThis.fetch;
    const prevToken = process.env.FXCHARTS_OANDA_TOKEN;
    const prevAcct = process.env.FXCHARTS_OANDA_ACCOUNT_ID;
    process.env.FXCHARTS_OANDA_TOKEN = 'test-token';
    process.env.FXCHARTS_OANDA_ACCOUNT_ID = '101-001-0000000-001';

    const encoder = new TextEncoder();
    let streamController!: ReadableStreamDefaultController<Uint8Array>;

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/pricing/stream')) {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
          },
        });
        return new Response(body, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
      }
      if (url.includes('/instruments/EUR_USD/candles')) {
        if (url.includes('granularity=D')) {
          return Response.json({
            instrument: 'EUR_USD',
            candles: [
              { time: '2026-12-12T22:00:00.000000000Z', volume: 120, mid: { o: '1.07700', h: '1.07760', l: '1.07680', c: '1.07740' }, complete: true },
              { time: '2026-12-14T00:00:00.000000000Z', volume: 45, mid: { o: '1.07740', h: '1.07810', l: '1.07730', c: '1.07790' }, complete: false },
            ],
          });
        }
        return Response.json({
          instrument: 'EUR_USD',
          candles: [
            { time: '2026-12-14T02:00:00.000000000Z', volume: 120, mid: { o: '1.07700', h: '1.07760', l: '1.07680', c: '1.07740' }, complete: true },
            { time: '2026-12-14T02:15:00.000000000Z', volume: 45, mid: { o: '1.07740', h: '1.07810', l: '1.07730', c: '1.07790' }, complete: false },
          ],
        });
      }
      return Response.json({ prices: [] });
    }));

    try {
      const { getOandaCandles, subscribeOandaStream } = await import('../src/server/oanda');

      // Live snapshot keeps complete:false; historical cursor (`until`) drops incomplete boundary bar.
      const liveBars = await getOandaCandles('EUR/USD', '15', 2, 'M');
      expect(liveBars).toHaveLength(2);
      expect(liveBars[1].close).toBe(1.0779);

      const historyBars = await getOandaCandles('EUR/USD', '15', 2, 'M', 1_797_215_000);
      expect(historyBars).toHaveLength(1);

      const quoteUpdates: number[] = [];
      let lastQuoteObj: Record<string, unknown> | undefined;
      const candleUpdates: { time: number; open: number; high: number; low: number; close: number; volume: number }[] = [];

      const unsubQuote = subscribeOandaStream('oanda:EUR/USD', null, msg => {
        if (msg.update?.kind === 'quote') {
          lastQuoteObj = msg.update.quote as Record<string, unknown>;
          if (quoteUpdates.at(-1) !== msg.update.quote.price) quoteUpdates.push(msg.update.quote.price);
        }
      });
      const unsubCandle = subscribeOandaStream('oanda:EUR/USD', '15', msg => {
        if (msg.update?.kind === 'candle') candleUpdates.push(msg.update.candle);
      });

      // Wait for 35ms stream coalescer + initial seed resolution.
      await new Promise(resolve => setTimeout(resolve, 80));
      expect(streamController).toBeDefined();

      // Emit 4 sub-second ticks within 1 second (250ms apart), then 1 rollover tick in the next M15 bar.
      const ticks = [
        { time: '2026-12-14T02:23:00.100000000Z', bid: '1.07800', ask: '1.07810' }, // mid 1.07805
        { time: '2026-12-14T02:23:00.350000000Z', bid: '1.07820', ask: '1.07830' }, // mid 1.07825 -> new high!
        { time: '2026-12-14T02:23:00.600000000Z', bid: '1.07710', ask: '1.07720' }, // mid 1.07715 -> new low!
        { time: '2026-12-14T02:23:00.850000000Z', bid: '1.07780', ask: '1.07790' }, // mid 1.07785
        { time: '2026-12-14T02:30:00.050000000Z', bid: '1.07790', ask: '1.07800' }, // mid 1.07795 -> new 02:30 M15 bar!
      ];
      for (const tick of ticks) {
        const line = JSON.stringify({
          type: 'PRICE',
          instrument: 'EUR_USD',
          time: tick.time,
          bids: [{ price: tick.bid }],
          asks: [{ price: tick.ask }],
        }) + '\n';
        streamController.enqueue(encoder.encode(line));
      }

      await new Promise(resolve => setTimeout(resolve, 40));

      expect(quoteUpdates).toEqual([1.07805, 1.07825, 1.07715, 1.07785, 1.07795]);
      expect(lastQuoteObj?.avgVolume30d).toBe(120);
      expect(lastQuoteObj?.low52w).toBe(1.0768);
      expect(lastQuoteObj?.high52w).toBe(1.07825);
      const m15Bucket = Date.parse('2026-12-14T02:15:00Z') / 1000;
      const nextBucket = Date.parse('2026-12-14T02:30:00Z') / 1000;
      const formedBars = candleUpdates.filter(c => c.time === m15Bucket);
      const lastFormed = formedBars.at(-1)!;
      expect(lastFormed.open).toBe(1.0774); // Preserved seeded open!
      expect(lastFormed.high).toBe(1.07825); // Expanded high wick!
      expect(lastFormed.low).toBe(1.07715); // Expanded low wick!
      expect(lastFormed.close).toBe(1.07785); // Updated close on 4th tick!
      expect(lastFormed.volume).toBe(49); // 45 seeded + 4 live ticks!

      const rolledBar = candleUpdates.find(c => c.time === nextBucket)!;
      expect(rolledBar).toEqual({ time: nextBucket, open: 1.07795, high: 1.07795, low: 1.07795, close: 1.07795, volume: 1 });

      unsubQuote();
      unsubCandle();
      try { streamController.close(); } catch {}
    } finally {
      vi.stubGlobal('fetch', originalFetch);
      if (prevToken === undefined) delete process.env.FXCHARTS_OANDA_TOKEN; else process.env.FXCHARTS_OANDA_TOKEN = prevToken;
      if (prevAcct === undefined) delete process.env.FXCHARTS_OANDA_ACCOUNT_ID; else process.env.FXCHARTS_OANDA_ACCOUNT_ID = prevAcct;
    }
  });
});

describe('5-decimal Forex price precision & TradingView pipette formatting', () => {
  it('retains 5 decimals across parseMarketKey, registerMarket, minMove, deltas, and pipette superscripts', async () => {
    const { parseMarketKey } = await import('../src/lib/markets');
    const {
      formatInstrumentPrice,
      formatSignedInstrumentDelta,
      formatTradingViewPriceParts,
      instrument,
      instrumentMinMove,
      registerMarket,
    } = await import('../src/lib/instruments');
    const { nextPriceTick } = await import('../src/lib/price-ticks');

    const parsed = parseMarketKey('oanda:EUR/USD')!;
    expect(parsed.pricePrecision).toBe(5);
    expect(parseMarketKey('backtest:EUR/USD')?.pricePrecision).toBe(5);
    expect(parseMarketKey('oanda:USD/JPY')?.pricePrecision).toBe(3);

    // Simulates /api/market registering a MarketRef without erasing precision
    registerMarket({ ...parsed, pricePrecision: undefined });
    expect(instrument('oanda:EUR/USD').precision).toBe(5);
    expect(instrumentMinMove('oanda:EUR/USD')).toBe(0.00001);

    expect(formatInstrumentPrice('oanda:EUR/USD', 1.07808)).toBe('1.07808');
    expect(formatSignedInstrumentDelta('oanda:EUR/USD', -0.00028)).toBe('−0.00028');
    expect(formatSignedInstrumentDelta('oanda:EUR/USD', 0.00014)).toBe('+0.00014');
    expect(formatTradingViewPriceParts('oanda:EUR/USD', 1.07808)).toEqual({ main: '1.0780', pipette: '8' });
    expect(formatTradingViewPriceParts('oanda:USD/JPY', 152.345)).toEqual({ main: '152.34', pipette: '5' });

    // Every single pipette tick (e.g. 1.07808 -> 1.07809) now produces a live tick update instead of collapsing to "1.08"
    const t0 = nextPriceTick(null, 'oanda:EUR/USD', 1.07808, 'live:5');
    const t1 = nextPriceTick(t0, 'oanda:EUR/USD', 1.07809, 'live:5');
    expect(t0.display).toBe('1.07808');
    expect(t1.display).toBe('1.07809');
    expect(t1.direction).toBe('up');
    expect(t1.sequence).toBe(1);
  });
});
