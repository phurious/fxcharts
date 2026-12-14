import fs from 'node:fs';
import path from 'node:path';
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

    // Stale lower cached precision cannot downgrade canonical 5-decimal FX precision
    registerMarket({ ...parsed, pricePrecision: 2 });
    expect(instrument('oanda:EUR/USD').precision).toBe(5);

    const { roundMid } = await import('../src/server/oanda');
    const { formatPipSpread } = await import('../src/lib/instruments');
    expect(roundMid('EUR/USD', 1.07789, 1.07802)).toBe(1.07796);
    expect(formatPipSpread('oanda:EUR/USD', 1.07788, 1.07802)).toBe('1.4');

    // Every single pipette tick (e.g. 1.07808 -> 1.07809) now produces a live tick update instead of collapsing to "1.08"
    const t0 = nextPriceTick(null, 'oanda:EUR/USD', 1.07808, 'live:5');
    const t1 = nextPriceTick(t0, 'oanda:EUR/USD', 1.07809, 'live:5');
    expect(t0.display).toBe('1.07808');
    expect(t1.display).toBe('1.07809');
    expect(t1.direction).toBe('up');
    expect(t1.sequence).toBe(1);
  });
});

describe('Unbounded Pine indicator candles (>5000 bars), removable Volume, seconds intervals, & LAN origin', () => {
  it('executes Pine indicators on >5000 candles (6500 bars) with no candle limit', async () => {
    const { NextRequest } = await import('next/server');
    const { POST } = await import('../src/app/api/pine/run/route');
    const { MAX_PINE_BARS } = await import('../src/server/pine-worker');
    const { MAX_CUSTOM_SCRIPT_BARS } = await import('../src/lib/customScript');

    expect(MAX_PINE_BARS).toBe(Number.POSITIVE_INFINITY);
    expect(MAX_CUSTOM_SCRIPT_BARS).toBe(Number.POSITIVE_INFINITY);

    const bars = Array.from({ length: 6500 }, (_, i) => {
      const c = Number((1.075 + Math.sin(i / 40) * 0.002).toFixed(5));
      return { time: 1_796_000_000 + i * 60, open: c, high: Number((c + 0.00015).toFixed(5)), low: Number((c - 0.00015).toFixed(5)), close: c, volume: 25 + (i % 40) };
    });

    const req = new NextRequest('http://192.168.2.23:8086/api/pine/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scriptId: 'ema', bars, symbol: 'oanda:EUR/USD', timeframe: '1', inputs: {} }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json() as { bars: number; plots: { data: { time: number }[] }[] };
    expect(body.bars).toBe(6500);
    expect(body.plots.length).toBeGreaterThan(0);
    expect(body.plots[0].data.length).toBe(6481); // 6500 minus 19 warmup bars for EMA(20)
    expect(body.plots[0].data.at(-1)?.time).toBe(bars.at(-1)!.time);
  });

  it('keeps seconds (1S/5S/15S/30S) distinct from minutes (1/5/15/30), allows showVolume=false, and accepts LAN hosts', async () => {
    const { backtestTf } = await import('../src/server/backtest');
    const { intervalChoices, intervalLabel, intervalDescription, isSecondsInterval } = await import('../src/lib/timeframes');
    const { isLocalOrLanHostname } = await import('../src/server/http');

    expect(backtestTf('1S')).toBe('S1');
    expect(backtestTf('15S')).toBe('S15');
    expect(backtestTf('1')).toBe('M1');
    expect(backtestTf('15')).toBe('M15');
    expect(isSecondsInterval('15S')).toBe(true);
    expect(isSecondsInterval('15')).toBe(false);
    expect(intervalLabel('15S')).toBe('15s');
    expect(intervalLabel('15')).toBe('15m');
    expect(intervalDescription('15S')).toBe('15 seconds');
    expect(intervalDescription('15')).toBe('15 minutes');

    const btChoices = intervalChoices('15', [], [], 'backtest').map(c => c.value);
    expect(btChoices).toContain('1S');
    expect(btChoices).toContain('15S');
    expect(btChoices).toContain('1');
    expect(btChoices).toContain('15');

    const removedVol = parseWorkspace({ ...DEFAULT_WORKSPACE, showVolume: false });
    expect(removedVol.showVolume).toBe(false);

    const { chartPalette } = await import('../src/components/chart');
    const hexRgb = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
    const contrastRatioToText = (bgHex: string, textHex: string, colorHex: string) => {
      const bg = hexRgb(bgHex), txt = hexRgb(textHex), col = hexRgb(colorHex);
      return [0, 1, 2].reduce((sum, k) => sum + Math.abs(col[k] - bg[k]) / Math.abs(txt[k] - bg[k]), 0) / 3;
    };
    const light = chartPalette('light');
    const dark = chartPalette('dark');
    expect(light.grid).toBe('#c4c9cf');
    expect(dark.grid).toBe('#31353f');
    const lightGain = contrastRatioToText(light.background, light.text, light.grid) - contrastRatioToText(light.background, light.text, '#dce0e5');
    const darkGain = contrastRatioToText(dark.background, dark.text, dark.grid) - contrastRatioToText(dark.background, dark.text, '#1e222d');
    expect(lightGain).toBeGreaterThan(0.095);
    expect(lightGain).toBeLessThan(0.105);
    expect(darkGain).toBeGreaterThan(0.095);
    expect(darkGain).toBeLessThan(0.105);

    expect(isLocalOrLanHostname('192.168.2.23')).toBe(true);
    expect(isLocalOrLanHostname('10.0.0.5')).toBe(true);
    expect(isLocalOrLanHostname('127.0.0.1')).toBe(true);
    expect(isLocalOrLanHostname('fxskynet')).toBe(true);
    expect(isLocalOrLanHostname('evil.example.com')).toBe(false);
  });

  it('preserves Pine input.color group/display metadata, >30 script inputs, and rgba/hex8 color splitting', async () => {
    const { NextRequest } = await import('next/server');
    const { POST } = await import('../src/app/api/pine/compile/route');
    const { parseCustomScriptInputs } = await import('../src/lib/customScript');
    const { splitHexAlpha, joinHexAlpha } = await import('../src/lib/indicator-style');

    const compileReq = new NextRequest('http://192.168.2.23:8086/api/pine/compile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scriptId: 'autotrendline' }),
    });
    const compileRes = await POST(compileReq);
    expect(compileRes.status).toBe(200);
    const compiled = await compileRes.json() as { inputs: { id: string; name: string; type: string; group?: string; display?: string }[] };
    const colorInputs = compiled.inputs.filter(i => i.type === 'color');
    expect(colorInputs.length).toBe(6);
    expect(colorInputs[0].group).toBe('Fractals');

    const acpReq = new NextRequest('http://192.168.2.23:8086/api/pine/compile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scriptId: 'acp' }),
    });
    const acpRes = await POST(acpReq);
    expect(acpRes.status).toBe(200);
    const acpBody = await acpRes.json() as { inputs: { id: string; type: string; display?: string; defval: string | number | boolean }[] };
    expect(acpBody.inputs.length).toBeGreaterThan(80);
    expect(acpBody.inputs.some(i => i.type === 'color' && i.display === 'none')).toBe(true);
    const fullInputsObj = Object.fromEntries(acpBody.inputs.map(i => [i.id, i.defval]));
    expect(Object.keys(parseCustomScriptInputs(fullInputsObj)).length).toBe(acpBody.inputs.length);

    expect(splitHexAlpha('#fbf46dff')).toEqual({ color: '#fbf46d', opacity: 1 });
    expect(splitHexAlpha('rgba(41, 98, 255, 0.5)')).toEqual({ color: '#2962ff', opacity: 0.5 });
    expect(joinHexAlpha('#2962ff', 0.5)).toBe('#2962ff80');
  });

  it('formats indicator lengths after names, builds DataWindow groups, and saves/loads full multi-chart layouts with drawings & paneHeights without login', async () => {
    const { formatCustomIndicatorTitle, formatTechnicalIndicatorTitle } = await import('../src/lib/indicator-style');
    const { resolveIndicatorSettings } = await import('../src/lib/indicator-settings');
    const { buildDataWindowGroups, preindexDataWindowSeries } = await import('../src/components/data-window');
    const { applySavedLayoutToWorkspace, exportSavedLayoutJson, extractLayoutSnapshot, parseImportedLayoutJson } = await import('../src/lib/layout-storage');
    const { arrangeCharts } = await import('../src/lib/layouts');
    const { GET, POST, PUT, DELETE } = await import('../src/app/api/layouts/route');

    const techSettings = resolveIndicatorSettings({ EMA: { period: 50 }, MACD: { fast: 12, slow: 26, signal: 9 } });
    expect(formatTechnicalIndicatorTitle('EMA', techSettings)).toEqual({ name: 'EMA', lengths: '50', full: 'EMA 50' });
    expect(formatTechnicalIndicatorTitle('MACD', techSettings)).toEqual({ name: 'MACD', lengths: '12, 26, 9', full: 'MACD 12, 26, 9' });

    const customFmt = formatCustomIndicatorTitle(
      { name: 'Zero-Lag MACD', inputs: { fast: 8, slow: 21, signal: 5, src: 'close', showHist: true, col: '#2962ff', hiddenLen: 99 } },
      {
        title: 'ZL MACD',
        inputs: [
          { id: 'fast', name: 'Fast', type: 'int', defval: 12 },
          { id: 'slow', name: 'Slow', type: 'int', defval: 26 },
          { id: 'signal', name: 'Signal', type: 'int', defval: 9 },
          { id: 'src', name: 'Source', type: 'source', defval: 'close' },
          { id: 'showHist', name: 'Show', type: 'bool', defval: true },
          { id: 'col', name: 'Color', type: 'color', defval: '#2962ff' },
          { id: 'hiddenLen', name: 'Hidden', type: 'int', defval: 99, display: 'none' },
        ],
      },
    );
    expect(customFmt).toEqual({ name: 'ZL MACD', lengths: '8, 21, 5', full: 'ZL MACD 8, 21, 5' });

    const candles = Array.from({ length: 30 }, (_, i) => {
      const c = Number((1.08 + i * 0.0002).toFixed(5));
      return { time: 1_796_100_000 + i * 60, open: Number((c - 0.0001).toFixed(5)), high: Number((c + 0.0002).toFixed(5)), low: Number((c - 0.0002).toFixed(5)), close: c, volume: 120 + i };
    });
    const customInstance = {
      id: 'inst-hma-1',
      scriptId: 'hma',
      name: 'Hull MA',
      source: '//@version=6\nindicator("HMA", overlay=true)\nplot(close)',
      inputs: { length: 14 },
      style: { plot_0: { color: '#bf2945', lineWidth: 2 } },
      color: '#bf2945',
    };
    const customState = [{
      id: 'inst-hma-1',
      loading: false,
      error: null,
      result: {
        title: 'HMA',
        overlay: true,
        bars: candles.length,
        inputs: [{ id: 'length', name: 'Length', type: 'int', defval: 9 }],
        plots: [
          { id: 'plot_0', title: 'HMA', style: 'line' as const, color: '#2962ff', width: 1, data: candles.map(b => ({ time: b.time, value: b.close })) },
          { id: 'plot_sig', title: 'Cross', style: 'shape' as const, color: '#22c55e', width: 1, data: [{ time: candles.at(-1)!.time, value: 1 }] },
        ],
      },
    }];
    const indexed = preindexDataWindowSeries(candles, ['EMA', 'RSI'], { EMA: { period: 10 }, RSI: { period: 14 } }, customState, null);
    const groups = buildDataWindowGroups({
      bar: candles.at(-1)!,
      symbol: 'oanda:EUR/USD',
      showVolume: true,
      indicators: ['EMA', 'RSI'],
      indicatorSettings: { EMA: { period: 10 }, RSI: { period: 14 } },
      customIndicators: [customInstance],
      customScript: customState,
      vhatkar: null,
      vhatkarSettings: { targetLines: 60, proximityATRMultiple: 5 },
      indexed,
    });
    expect(groups.map(g => g.id)).toEqual(['volume', 'tech:EMA', 'custom:inst-hma-1', 'tech:RSI']);
    const hmaGroup = groups.find(g => g.id === 'custom:inst-hma-1')!;
    expect(hmaGroup.rows[0].label).toBe('HMA 14');
    expect(hmaGroup.rows[0].color).toBe('#bf2945');
    expect(hmaGroup.rows[0].value).toBe(candles.at(-1)!.close.toFixed(5));
    expect(hmaGroup.rows[1].label).toBe('HMA 14 · Cross');
    expect(hmaGroup.rows[1].value).toBe('1');

    // Multi-chart layout persistence without login on LAN HTTP
    const twoChartWs = arrangeCharts(
      {
        ...DEFAULT_WORKSPACE,
        mode: 'live',
        symbol: 'oanda:EUR/USD',
        indicators: ['EMA', 'RSI'],
        customIndicators: [customInstance],
        paneHeights: { 'tech:RSI': 212 },
        indicatorsFolded: true,
        drawings: [{
          id: 'draw-trend-1',
          type: 'trend',
          symbol: 'oanda:EUR/USD',
          color: '#bf2945',
          points: [
            { time: candles[5].time, price: candles[5].low },
            { time: candles[20].time, price: candles[20].high },
          ],
        }],
      },
      'two-columns',
    );
    const uniqueLayoutName = 'FX Dual Setup ' + Date.now();
    const snapshot = extractLayoutSnapshot(twoChartWs);
    const createRes = await POST(new Request('http://192.168.2.23:8086/api/layouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '192.168.2.23:8086', Origin: 'http://192.168.2.23:8086' },
      body: JSON.stringify({ name: uniqueLayoutName, config: twoChartWs.multiChart, snapshot }),
    }));
    expect(createRes.status).toBe(201);
    const created = (await createRes.json() as { layout: import('../src/lib/types').SavedChartLayout }).layout;
    expect(created.config.arrangement).toBe('two-columns');
    expect(created.config.charts[1].symbol).toBe('oanda:GBP/USD');
    expect(created.config.charts[0].paneHeights).toEqual({ 'tech:RSI': 212 });
    expect(created.config.charts[0].indicatorsFolded).toBe(true);
    expect(created.snapshot?.drawings).toHaveLength(1);

    // JSON export/import round-trip
    const imported = parseImportedLayoutJson(exportSavedLayoutJson(created));
    expect(imported.name).toBe(uniqueLayoutName);
    expect(imported.snapshot?.drawings).toHaveLength(1);

    // Apply layout back onto a clean single-chart workspace
    const applied = applySavedLayoutToWorkspace(DEFAULT_WORKSPACE, created);
    expect(applied.multiChart?.arrangement).toBe('two-columns');
    expect(applied.multiChart?.charts[0].customIndicators?.[0].color).toBe('#bf2945');
    expect(applied.drawings).toHaveLength(1);
    expect(applied.drawings?.[0].color).toBe('#bf2945');

    // Update & cleanup via PUT / GET / DELETE
    const updateRes = await PUT(new Request(`http://192.168.2.23:8086/api/layouts?id=${encodeURIComponent(created.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Host: '192.168.2.23:8086', Origin: 'http://192.168.2.23:8086' },
      body: JSON.stringify({ name: uniqueLayoutName, config: created.config, snapshot: { ...snapshot, drawings: [] } }),
    }));
    expect(updateRes.status).toBe(200);
    const listRes = await GET(new Request('http://192.168.2.23:8086/api/layouts', { headers: { Host: '192.168.2.23:8086' } }));
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json() as { layouts: import('../src/lib/types').SavedChartLayout[] }).layouts;
    expect(listed.find(l => l.id === created.id)?.snapshot?.drawings).toHaveLength(0);

    const delRes = await DELETE(new Request(`http://192.168.2.23:8086/api/layouts?id=${encodeURIComponent(created.id)}`, {
      method: 'DELETE',
      headers: { Host: '192.168.2.23:8086', Origin: 'http://192.168.2.23:8086' },
    }));
    expect(delRes.status).toBe(200);
  });

  it('enforces vertical 1-per-line indicator legend stacks and subpane strips without legacy button-crush rules', () => {
    const pickerCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/color-picker.css'), 'utf8');
    const refCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/reference-match.css'), 'utf8');
    const globalsCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

    const chartTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chart.tsx'), 'utf8');
    expect(pickerCss).toMatch(/\.indicator-legends-row\s*\{[^}]*flex-direction:\s*column\s*!important[^}]*flex:\s*0\s+0\s+100%\s*!important/s);
    expect(pickerCss).toMatch(/\.indicator-legends-stack\s*\{[^}]*flex-direction:\s*column\s*!important/s);
    expect(pickerCss).toMatch(/\.grid-single\s+\.indicator-legends-stack\s*\{[^}]*--pane0-height/s);
    expect(pickerCss).toMatch(/\.technical-indicator-legends,\s*\.customScript-indicator-legends,\s*\.customScript-strategy-legends,\s*\.lg-pane-strip,\s*\.lg-pane-strip-host\s*\{[^}]*flex-direction:\s*column\s*!important/s);
    expect(pickerCss).toMatch(/\.lg-pane-strip-host\s*\{[^}]*position:\s*absolute/s);
    expect(chartTsx).toContain('resolvePlotCell');
    expect(chartTsx).not.toContain('row.children[1] ??');
    expect(refCss).not.toContain('.technical-indicator-legend > button');
    expect(refCss).not.toContain('.vhatkar-legend>button');
    expect(globalsCss).not.toContain('.volume-legend > button');
  });

  it('disables crosshair intersection dots on all indicator series and mounts unconditional Autofit buttons that scale strictly to visible bars', () => {
    const chartTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chart.tsx'), 'utf8');
    const pickerCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/color-picker.css'), 'utf8');

    expect(chartTsx).toMatch(/api\.addSeries\(LineSeries,\s*\{\s*\.\.\.options,\s*crosshairMarkerVisible:\s*false,\s*pointMarkersVisible:\s*false/);
    expect(chartTsx).toContain('makeAnchorAutoscale');
    expect(chartTsx).toContain('scriptSubPriceFormat');
    expect(chartTsx).not.toContain('index % 2 ? high : low');
    expect(chartTsx).not.toContain('forceEnable ?? !currentlyAuto');
    expect(chartTsx).toContain("btn.className = 'lg-pane-autofit-btn'");
    expect(chartTsx).toContain('autofitPane(targetIdx)');
    expect(chartTsx).toContain('.lg-pane-strip-host, .lg-pane-autofit-btn, .color-picker');
    expect(pickerCss).toMatch(/\.lg-pane-autofit-btn\s*\{[^}]*position:\s*absolute/s);
    expect(pickerCss).toContain('.lg-pane-autofit-btn[data-manual-scale="true"]');
    expect(pickerCss).toContain('.lg-pane-autofit-btn[data-autofit="true"] svg');
  });

  it('maps Pine subpane hlines, fills, circle plots, and overlay trendline drawings cleanly without phantom empty line series', async () => {
    const { NextRequest } = await import('next/server');
    const { POST } = await import('../src/app/api/pine/run/route');

    const bars = Array.from({ length: 240 }, (_, i) => {
      const c = Number((0.58 + Math.sin(i * 0.18) * 0.0025).toFixed(5));
      return { time: 1_796_000_000 + i * 900, open: Number((c - 0.0002).toFixed(5)), high: Number((c + 0.0006).toFixed(5)), low: Number((c - 0.0006).toFixed(5)), close: c, volume: 120 + (i % 40) };
    });

    const runScript = async (scriptId: string) => {
      const req = new NextRequest('http://192.168.2.23:8086/api/pine/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scriptId, bars, symbol: 'oanda:NZD/USD', timeframe: '15', inputs: {} }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      return await res.json() as import('../src/lib/types').CustomScriptResult;
    };

    const stochRsi = await runScript('stoch_rsi');
    expect(stochRsi.overlay).toBe(false);
    expect(stochRsi.plots.filter(p => p.style === 'line').map(p => p.title)).toEqual(['%K', '%D']);
    expect(stochRsi.plots.filter(p => p.style === 'hline').map(p => p.id)).toEqual(['p_2', 'p_3']);
    const fillPlot = stochRsi.plots.find(p => p.style === 'fill');
    expect(fillPlot?.plot1).toBe('p_2');
    expect(fillPlot?.plot2).toBe('p_3');
    expect(fillPlot?.data.length).toBeGreaterThanOrEqual(2);

    const chand = await runScript('chand');
    expect(chand.plots.filter(p => p.style === 'circles').map(p => p.title)).toEqual(['Breach up', 'Breach down']);

    const autoTl = await runScript('autotrendline');
    expect(autoTl.plots.filter(p => p.style === 'line').map(p => p.title)).toEqual(['TT', 'TB']);
    expect(autoTl.plots.filter(p => p.style === 'shape').length).toBeGreaterThan(0);
    expect(autoTl.drawings?.lines.length).toBeGreaterThan(0);
  });
});
