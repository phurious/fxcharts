import type { Candle, Interval, PublicTrade, Quote } from '../lib/types';
import type { StreamUpdate } from '../lib/market-stream';
import { adapterPricePrecision } from '../lib/markets';
import { aggregateCandles, intervalMinutes, intervalStart, sourceInterval } from '../lib/timeframes';

// Oanda v20 REST + real-time pricing stream adapter (practice or live via FXCHARTS_OANDA_ENV).
// Multiplexes all active Oanda instrument subscriptions over a single upstream
// chunked /v3/accounts/{accountId}/pricing/stream connection (up to 4 ticks/sec/pair).
const HOSTS = { practice: 'https://api-fxpractice.oanda.com', live: 'https://api-fxtrade.oanda.com' } as const;
const STREAM_HOSTS = { practice: 'https://stream-fxpractice.oanda.com', live: 'https://stream-fxtrade.oanda.com' } as const;

const GRANULARITY: Record<string, string> = {
  '5S': 'S5',
  '10S': 'S10',
  '15S': 'S15',
  '30S': 'S30',
  '1': 'M1',
  '2': 'M2',
  '4': 'M4',
  '5': 'M5',
  '10': 'M10',
  '15': 'M15',
  '30': 'M30',
  '60': 'H1',
  '120': 'H2',
  '180': 'H3',
  '240': 'H4',
  '360': 'H6',
  '480': 'H8',
  '720': 'H12',
  '1440': 'D',
  '10080': 'W',
  '1M': 'M',
};

const OANDA_TIMEFRAMES: Record<string, true> = {
  '5s': true,
  '10s': true,
  '15s': true,
  '30s': true,
  '1m': true,
  '2m': true,
  '5m': true,
  '10m': true,
  '15m': true,
  '30m': true,
  '1h': true,
  '2h': true,
  '3h': true,
  '4h': true,
  '1d': true,
  '1w': true,
  '1M': true,
};

export type OandaStreamMessage = {
  channel: 'ticker' | 'candle';
  update?: StreamUpdate;
  error?: string;
  polling?: boolean;
  expired?: boolean;
};

export function oandaConfig() {
  const token = process.env.FXCHARTS_OANDA_TOKEN ?? process.env.OANDA_API_TOKEN;
  const accountId = process.env.FXCHARTS_OANDA_ACCOUNT_ID ?? process.env.OANDA_ACCOUNT_ID;
  const rawEnv = process.env.FXCHARTS_OANDA_ENV;
  const environment: keyof typeof HOSTS = rawEnv === 'live' ? 'live' : 'practice';
  if (!token || !accountId) {
    throw new Error('Oanda credentials missing. Set FXCHARTS_OANDA_TOKEN and FXCHARTS_OANDA_ACCOUNT_ID in .env.local.');
  }
  return { token, accountId, host: HOSTS[environment], streamHost: STREAM_HOSTS[environment] };
}

// EUR/USD -> EUR_USD (Oanda instrument format)
export function oandaInstrument(symbol: string): string {
  return symbol.replace('/', '_');
}

// EUR_USD -> EUR/USD
export function oandaPair(instrument: string): string {
  return instrument.replace('_', '/');
}

export function parseOandaTimeMs(raw: string | undefined, fallback = Date.now()): number {
  if (!raw || typeof raw !== 'string') return fallback;
  const normalized = (raw.endsWith('Z') ? raw : raw + 'Z').replace(/(\.\d{3})\d+Z$/, '$1Z');
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function roundMid(pair: string, bid: number, ask: number): number {
  const [base = '', quote = ''] = pair.split('/');
  const decimals = adapterPricePrecision('oanda', base, quote) ?? 5;
  const scale = 10 ** decimals;
  // Scale to integer pipettes before halving so IEEE-754 float representations
  // (e.g. (1.07789 + 1.07802)/2 = 1.0779549999999999) round cleanly to 1.07796.
  return Math.round((Math.round(bid * scale) + Math.round(ask * scale)) / 2) / scale;
}

async function oandaRequest<T>(path: string): Promise<T> {
  const { token, host } = oandaConfig();
  const response = await fetch(host + path, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Oanda API ${response.status}: ${body.slice(0, 200) || response.statusText}`);
  }
  return await response.json() as T;
}

type CandleRow = {
  time: string;
  volume: number;
  bid?: { o: string; h: string; l: string; c: string };
  ask?: { o: string; h: string; l: string; c: string };
  mid?: { o: string; h: string; l: string; c: string };
  complete: boolean;
};

type CandleResponse = { instrument: string; candles: CandleRow[] };

async function fetchOandaGranularityCandles(
  symbol: string,
  granularity: string,
  bucketInterval: Interval | null,
  count: number,
  price: 'M' | 'B' | 'A',
  until?: number,
): Promise<Candle[]> {
  const instrument = oandaInstrument(symbol);
  const query = new URLSearchParams({ granularity, count: String(Math.min(Math.max(1, count), 5000)), price });
  if (until !== undefined) {
    query.set('to', new Date(until * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'));
  }
  const body = await oandaRequest<CandleResponse>(`/v3/instruments/${instrument}/candles?${query}`);
  const rows = body.candles ?? [];
  const candles: Candle[] = [];
  for (const row of rows) {
    const values = row.mid ?? row.bid ?? row.ask;
    // Retain the live forming candle (complete === false) for real-time views;
    // only historical `until` pages exclude an incomplete boundary bar.
    if (!values || (until !== undefined && row.complete === false)) continue;
    const rawSec = Math.floor(parseOandaTimeMs(row.time) / 1000);
    const open = Number(values.o), high = Number(values.h), low = Number(values.l), close = Number(values.c);
    if (![open, high, low, close].every(Number.isFinite) || rawSec <= 0) continue;
    const time = bucketInterval ? intervalStart(rawSec, bucketInterval) : rawSec;
    candles.push({ time, open, high, low, close, volume: row.volume ?? 0 });
  }
  const unique = new Map<number, Candle>();
  for (const candle of candles) unique.set(candle.time, candle);
  return [...unique.values()].sort((a, b) => a.time - b.time);
}

export async function getOandaCandles(
  symbol: string,
  interval: Interval,
  count = 500,
  price: 'M' | 'B' | 'A' = 'M',
  until?: number,
): Promise<Candle[]> {
  const direct = GRANULARITY[interval];
  if (direct) {
    return fetchOandaGranularityCandles(symbol, direct, interval, count, price, until);
  }
  const base = sourceInterval(OANDA_TIMEFRAMES, interval);
  const baseGranularity = base ? GRANULARITY[base] : undefined;
  if (!base || !baseGranularity) {
    throw new Error(`Oanda does not support this timeframe (${interval}).`);
  }
  const ratio = Math.max(1, Math.ceil(intervalMinutes(interval) / intervalMinutes(base)));
  const rawCount = Math.min(5000, count * ratio + ratio * 2);
  const baseCandles = await fetchOandaGranularityCandles(symbol, baseGranularity, base, rawCount, price, until);
  const aggregated = aggregateCandles(baseCandles, interval, base);
  return aggregated.slice(-count);
}

export type OandaTickEvent = {
  pair: string;
  instrument: string;
  bid: number;
  ask: number;
  mid: number;
  timeMs: number;
};

type HubSubscriber = {
  onTick: (tick: OandaTickEvent, quote: Quote) => void;
  onQuoteRefresh?: (quote: Quote) => void;
  onHeartbeat?: () => void;
  onError?: (message: string) => void;
};

type DayStat = {
  dayBucket: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  avgVolume30d?: number;
  low52w?: number;
  high52w?: number;
  seeded: boolean;
  seedPromise?: Promise<void>;
};

const MAX_TICK_BUFFER = 25_000;
const TRIM_TICK_BUFFER = 20_000;

class OandaPricingHub {
  private subscribers = new Map<string, Set<HubSubscriber>>();
  private latestQuotes = new Map<string, { quote: Quote; updatedAt: number }>();
  private dayStats = new Map<string, DayStat>();
  private tickBuffers = new Map<string, PublicTrade[]>();
  private backfilledPairs = new Set<string>();
  private activeInstruments = new Set<string>();
  private abort?: AbortController;
  private syncTimer?: ReturnType<typeof setTimeout>;
  private idleCloseTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private watchdog?: ReturnType<typeof setTimeout>;
  private backoffMs = 250;
  private tickSeq = 0;

  subscribe(pair: string, subscriber: HubSubscriber): () => void {
    let group = this.subscribers.get(pair);
    if (!group) {
      group = new Set();
      this.subscribers.set(pair, group);
    }
    group.add(subscriber);
    if (this.idleCloseTimer) {
      clearTimeout(this.idleCloseTimer);
      this.idleCloseTimer = undefined;
    }
    this.scheduleSync();
    return () => {
      const current = this.subscribers.get(pair);
      current?.delete(subscriber);
      if (current && !current.size) this.subscribers.delete(pair);
      this.scheduleSync();
    };
  }

  latestQuote(pair: string, maxAgeMs = 10_000): { quote: Quote; updatedAt: number } | undefined {
    const entry = this.latestQuotes.get(pair);
    return entry && Date.now() - entry.updatedAt <= maxAgeMs ? entry : undefined;
  }

  recordTick(pair: string, timeMs: number, mid: number) {
    let buffer = this.tickBuffers.get(pair);
    if (!buffer) {
      buffer = [];
      this.tickBuffers.set(pair, buffer);
    }
    const last = buffer.at(-1);
    const safeTime = last && timeMs <= last.time ? last.time + 1 : timeMs;
    buffer.push({ id: `${safeTime}-${++this.tickSeq}`, time: safeTime, price: mid, amount: 1 });
    if (buffer.length > MAX_TICK_BUFFER) {
      buffer.splice(0, buffer.length - TRIM_TICK_BUFFER);
    }
  }

  async ticksRange(pair: string, fromMs: number, beforeMs: number): Promise<PublicTrade[]> {
    let buffer = this.tickBuffers.get(pair) ?? [];
    // Seed 5-second historical resolution prior to the live stream start so
    // switching a chart to the Ticks style renders an immediate history curve.
    if (!this.backfilledPairs.has(pair) && buffer.length < 60) {
      this.backfilledPairs.add(pair);
      try {
        const s5 = await fetchOandaGranularityCandles(pair, 'S5', null, 500, 'M');
        const earliestLive = buffer[0]?.time ?? Infinity;
        const seeded: PublicTrade[] = [];
        for (const bar of s5) {
          const tMs = bar.time * 1000;
          if (tMs >= earliestLive) break;
          seeded.push({ id: `s5-${tMs}`, time: tMs, price: bar.close, amount: Math.max(1, bar.volume) });
        }
        if (seeded.length) {
          buffer = [...seeded, ...buffer];
          this.tickBuffers.set(pair, buffer);
        }
      } catch {
        // Live ticks and quote fallback still serve the window if S5 seed fails.
      }
    }
    const slice = buffer.filter(trade => trade.time >= fromMs && trade.time <= beforeMs);
    if (slice.length) return slice;
    try {
      const quote = await getOandaQuote(pair);
      const now = Math.min(beforeMs, Math.max(fromMs, Date.now()));
      return [{ id: `q-${now}`, time: now, price: quote.price, amount: 1 }];
    } catch {
      return [];
    }
  }

  private seedDailyStats(pair: string, target: DayStat): Promise<void> {
    if (target.seedPromise) return target.seedPromise;
    target.seedPromise = getOandaCandles(pair, '1440', 260, 'M').then(bars => {
      if (!bars.length || this.dayStats.get(pair) !== target) return;
      const today = bars.at(-1)!;
      target.open = today.open;
      target.high = Math.max(target.high, today.high);
      target.low = Math.min(target.low, today.low);
      target.volume = Math.max(target.volume, today.volume);
      const completed30 = (bars.length > 1 ? bars.slice(0, -1) : bars).slice(-30);
      if (completed30.length) {
        target.avgVolume30d = Math.round(completed30.reduce((sum, bar) => sum + bar.volume, 0) / completed30.length);
      }
      let low52 = target.low, high52 = target.high;
      for (const bar of bars) {
        if (bar.low < low52) low52 = bar.low;
        if (bar.high > high52) high52 = bar.high;
      }
      target.low52w = low52;
      target.high52w = high52;
      target.seeded = true;
      const latest = this.latestQuotes.get(pair);
      if (latest) {
        const refreshed = this.composeQuote(pair, latest.quote.bid ?? latest.quote.price, latest.quote.ask ?? latest.quote.price, latest.quote.price, target);
        this.latestQuotes.set(pair, { quote: refreshed, updatedAt: Date.now() });
        const subs = this.subscribers.get(pair);
        if (subs) {
          for (const sub of subs) sub.onQuoteRefresh?.(refreshed);
        }
      }
    }).catch(() => {
      target.seedPromise = undefined;
    });
    return target.seedPromise;
  }

  private composeQuote(pair: string, bid: number, ask: number, mid: number, stat: DayStat): Quote {
    const change = stat.open > 0 ? ((mid / stat.open) - 1) * 100 : 0;
    return {
      symbol: 'oanda:' + pair,
      price: mid,
      bid,
      ask,
      open: stat.open,
      high: stat.high,
      low: stat.low,
      volume: stat.volume,
      change,
      ...(stat.avgVolume30d !== undefined ? { avgVolume30d: stat.avgVolume30d } : {}),
      ...(stat.low52w !== undefined ? { low52w: Math.min(stat.low52w, mid) } : {}),
      ...(stat.high52w !== undefined ? { high52w: Math.max(stat.high52w, mid) } : {}),
    };
  }

  private ensureStat(pair: string, mid: number, timeMs: number, incrementVolume: boolean): DayStat {
    const dayBucket = Math.floor(timeMs / 86_400_000);
    let stat = this.dayStats.get(pair);
    if (!stat || stat.dayBucket !== dayBucket) {
      stat = { dayBucket, open: mid, high: mid, low: mid, volume: incrementVolume ? 1 : 0, seeded: false };
      this.dayStats.set(pair, stat);
    } else {
      stat.high = Math.max(stat.high, mid);
      stat.low = Math.min(stat.low, mid);
      if (stat.low52w !== undefined) stat.low52w = Math.min(stat.low52w, mid);
      if (stat.high52w !== undefined) stat.high52w = Math.max(stat.high52w, mid);
      if (incrementVolume) stat.volume += 1;
    }
    if (!stat.seeded && !stat.seedPromise) {
      void this.seedDailyStats(pair, stat);
    }
    return stat;
  }

  private buildQuote(pair: string, bid: number, ask: number, mid: number, timeMs: number): Quote {
    const stat = this.ensureStat(pair, mid, timeMs, true);
    const quote = this.composeQuote(pair, bid, ask, mid, stat);
    this.latestQuotes.set(pair, { quote, updatedAt: Date.now() });
    return quote;
  }

  async buildSeededRestQuote(pair: string, bid: number, ask: number, mid: number, timeMs: number): Promise<Quote> {
    const stat = this.ensureStat(pair, mid, timeMs, false);
    if (!stat.seeded) await this.seedDailyStats(pair, stat);
    stat.high = Math.max(stat.high, mid);
    stat.low = Math.min(stat.low, mid);
    const quote = this.composeQuote(pair, bid, ask, mid, stat);
    this.latestQuotes.set(pair, { quote, updatedAt: Date.now() });
    return quote;
  }

  private neededInstruments(): string[] {
    const out: string[] = [];
    for (const [pair, subs] of this.subscribers) {
      if (subs.size > 0) out.push(oandaInstrument(pair));
    }
    return out.sort();
  }

  private scheduleSync() {
    if (this.syncTimer) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = undefined;
      this.sync();
    }, 35);
    this.syncTimer.unref?.();
  }

  private sync() {
    const needed = this.neededInstruments();
    if (!needed.length) {
      if (!this.idleCloseTimer) {
        this.idleCloseTimer = setTimeout(() => {
          this.idleCloseTimer = undefined;
          if (!this.neededInstruments().length) this.stopStream();
        }, 1500);
        this.idleCloseTimer.unref?.();
      }
      return;
    }
    if (this.abort && !this.abort.signal.aborted && needed.every(inst => this.activeInstruments.has(inst))) {
      return;
    }
    this.stopStream();
    void this.connect(needed);
  }

  private stopStream() {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = undefined; }
    if (this.watchdog) { clearTimeout(this.watchdog); this.watchdog = undefined; }
    const current = this.abort;
    this.abort = undefined;
    this.activeInstruments.clear();
    current?.abort();
  }

  private resetWatchdog(controller: AbortController) {
    if (this.watchdog) clearTimeout(this.watchdog);
    // Oanda pricing stream sends a HEARTBEAT every 5s; 15s of silence indicates a dead socket.
    this.watchdog = setTimeout(() => {
      if (this.abort === controller) controller.abort();
    }, 15_000);
    this.watchdog.unref?.();
  }

  private notifyError(message: string) {
    for (const subs of this.subscribers.values()) {
      for (const sub of subs) sub.onError?.(message);
    }
  }

  private notifyHeartbeat() {
    for (const subs of this.subscribers.values()) {
      for (const sub of subs) sub.onHeartbeat?.();
    }
  }

  private async connect(instruments: string[]) {
    const controller = new AbortController();
    this.abort = controller;
    this.activeInstruments = new Set(instruments);
    this.resetWatchdog(controller);

    try {
      const { token, accountId, streamHost } = oandaConfig();
      const url = `${streamHost}/v3/accounts/${accountId}/pricing/stream?instruments=${encodeURIComponent(instruments.join(','))}`;
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!response.ok || !response.body) {
        const text = await response.text().catch(() => '');
        throw new Error(`Oanda stream ${response.status}: ${text.slice(0, 180) || response.statusText}`);
      }
      this.backoffMs = 250;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let carry = '';

      for (;;) {
        const { value, done } = await reader.read();
        if (done || controller.signal.aborted) break;
        this.resetWatchdog(controller);
        carry += decoder.decode(value, { stream: true });
        let newline = carry.indexOf('\n');
        while (newline >= 0) {
          const line = carry.slice(0, newline).trim();
          carry = carry.slice(newline + 1);
          newline = carry.indexOf('\n');
          if (!line) continue;
          this.handleLine(line);
        }
      }
    } catch (error) {
      if (this.abort !== controller) return; // Intentional restart for subscription change.
      this.notifyError(error instanceof Error ? error.message : 'Oanda pricing stream disconnected.');
    } finally {
      if (this.abort === controller) {
        if (this.watchdog) { clearTimeout(this.watchdog); this.watchdog = undefined; }
        this.abort = undefined;
        this.activeInstruments.clear();
        if (this.neededInstruments().length && !this.retryTimer) {
          const delay = this.backoffMs;
          this.backoffMs = Math.min(5_000, this.backoffMs * 2);
          this.retryTimer = setTimeout(() => {
            this.retryTimer = undefined;
            this.sync();
          }, delay);
          this.retryTimer.unref?.();
        }
      }
    }
  }

  private handleLine(line: string) {
    let payload: {
      type?: string;
      instrument?: string;
      time?: string;
      bids?: { price: string }[];
      asks?: { price: string }[];
      closeoutBid?: string;
      closeoutAsk?: string;
    };
    try {
      payload = JSON.parse(line);
    } catch {
      return;
    }
    if (payload.type === 'HEARTBEAT') {
      this.notifyHeartbeat();
      return;
    }
    if (payload.type !== 'PRICE' || typeof payload.instrument !== 'string') return;
    const bid = Number(payload.bids?.[0]?.price ?? payload.closeoutBid);
    const ask = Number(payload.asks?.[0]?.price ?? payload.closeoutAsk);
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) return;

    const pair = oandaPair(payload.instrument);
    const mid = roundMid(pair, bid, ask);
    const timeMs = parseOandaTimeMs(payload.time);
    this.recordTick(pair, timeMs, mid);
    const quote = this.buildQuote(pair, bid, ask, mid, timeMs);
    const tick: OandaTickEvent = { pair, instrument: payload.instrument, bid, ask, mid, timeMs };
    const subs = this.subscribers.get(pair);
    if (!subs) return;
    for (const sub of subs) sub.onTick(tick, quote);
  }
}

const HUB_VERSION = 2;
const globalRoot = globalThis as typeof globalThis & { fxchartsOandaHub?: OandaPricingHub & { __version?: number } };
function oandaHub(): OandaPricingHub {
  const existing = globalRoot.fxchartsOandaHub;
  if (existing && existing.__version === HUB_VERSION && typeof existing.buildSeededRestQuote === 'function') {
    return existing;
  }
  const fresh = new OandaPricingHub() as OandaPricingHub & { __version?: number };
  fresh.__version = HUB_VERSION;
  globalRoot.fxchartsOandaHub = fresh;
  return fresh;
}

export async function getOandaQuote(symbol: string): Promise<Quote> {
  const cached = oandaHub().latestQuote(symbol, 5_000);
  if (cached) return { ...cached.quote, symbol };
  const instrument = oandaInstrument(symbol);
  const body = await oandaRequest<{
    prices: {
      instrument: string;
      time: string;
      bids: { price: string }[];
      asks: { price: string }[];
      closeoutBid?: string;
      closeoutAsk?: string;
      status: string;
    }[];
  }>(`/v3/accounts/${oandaConfig().accountId}/pricing?instruments=${instrument}`);
  const price = body.prices?.[0];
  if (!price) throw new Error(`No Oanda price for ${symbol}.`);
  const bid = Number(price.bids?.[0]?.price ?? price.closeoutBid);
  const ask = Number(price.asks?.[0]?.price ?? price.closeoutAsk);
  // Dormant accounts and off-hours instruments report status non-tradeable but
  // still carry valid bid/ask — a chart can display those prices.
  if (![bid, ask].every(Number.isFinite) || bid <= 0 || ask <= 0) {
    throw new Error(`No tradable Oanda price for ${symbol} (${price.status}).`);
  }
  const mid = roundMid(symbol, bid, ask);
  const timeMs = parseOandaTimeMs(price.time);
  const enriched = await oandaHub().buildSeededRestQuote(symbol, bid, ask, mid, timeMs);
  return { ...enriched, symbol };
}

export async function getOandaTicksRange(symbol: string, fromMs: number, beforeMs: number): Promise<PublicTrade[]> {
  return oandaHub().ticksRange(symbol, fromMs, beforeMs);
}

export function subscribeOandaStream(
  key: string,
  interval: Interval | null,
  publish: (message: OandaStreamMessage) => void,
): () => void {
  const pair = key.startsWith('oanda:') ? key.slice('oanda:'.length) : key;
  const hub = oandaHub();

  if (interval === null) {
    let emitted = false;
    let stopped = false;
    const warm = hub.latestQuote(pair, 30_000);
    if (warm) {
      emitted = true;
      publish({
        channel: 'ticker',
        update: { kind: 'quote', symbol: key, quote: { ...warm.quote, symbol: key }, eventTime: warm.updatedAt, receivedAt: Date.now() },
      });
    }
    const unsubscribe = hub.subscribe(pair, {
      onTick(tick, quote) {
        if (stopped) return;
        emitted = true;
        publish({
          channel: 'ticker',
          update: { kind: 'quote', symbol: key, quote: { ...quote, symbol: key }, eventTime: tick.timeMs, receivedAt: Date.now() },
        });
      },
      onQuoteRefresh(quote) {
        if (stopped) return;
        const now = Date.now();
        publish({
          channel: 'ticker',
          update: { kind: 'quote', symbol: key, quote: { ...quote, symbol: key }, eventTime: now, receivedAt: now },
        });
      },
      onHeartbeat() {
        if (stopped || emitted) return;
        emitted = true;
        void getOandaQuote(pair).then(quote => {
          if (stopped) return;
          const now = Date.now();
          publish({
            channel: 'ticker',
            update: { kind: 'quote', symbol: key, quote: { ...quote, symbol: key }, eventTime: now, receivedAt: now },
          });
        }).catch(() => {});
      },
      onError(error) {
        if (!stopped) publish({ channel: 'ticker', error });
      },
    });
    return () => {
      stopped = true;
      unsubscribe();
    };
  }

  let stopped = false;
  let seeded = false;
  let currentBar: Candle | null = null;
  let pendingTicks: OandaTickEvent[] = [];
  let reconcileTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleClosedBarReconcile = (closedBucket: number) => {
    if (reconcileTimer) clearTimeout(reconcileTimer);
    reconcileTimer = setTimeout(() => {
      reconcileTimer = undefined;
      if (stopped) return;
      void getOandaCandles(pair, interval, 3, 'M').then(bars => {
        if (stopped) return;
        const closed = bars.find(bar => bar.time === closedBucket);
        if (closed) {
          publish({
            channel: 'candle',
            update: { kind: 'candle', symbol: key, candle: closed, eventTime: Date.now(), receivedAt: Date.now() },
          });
        }
      }).catch(() => {});
    }, 1_500);
    reconcileTimer.unref?.();
  };

  const foldTick = (tick: OandaTickEvent): boolean => {
    const bucket = intervalStart(Math.floor(tick.timeMs / 1000), interval);
    if (!currentBar || bucket > currentBar.time) {
      const previousBucket = currentBar?.time;
      currentBar = { time: bucket, open: tick.mid, high: tick.mid, low: tick.mid, close: tick.mid, volume: 1 };
      if (previousBucket !== undefined && bucket > previousBucket) {
        scheduleClosedBarReconcile(previousBucket);
      }
      return true;
    }
    if (bucket === currentBar.time) {
      currentBar = {
        time: currentBar.time,
        open: currentBar.open,
        high: Math.max(currentBar.high, tick.mid),
        low: Math.min(currentBar.low, tick.mid),
        close: tick.mid,
        volume: currentBar.volume + 1,
      };
      return true;
    }
    return false;
  };

  const unsubscribe = hub.subscribe(pair, {
    onTick(tick) {
      if (stopped) return;
      if (!seeded) {
        pendingTicks.push(tick);
        if (pendingTicks.length > 512) pendingTicks.shift();
        return;
      }
      if (foldTick(tick) && currentBar) {
        publish({
          channel: 'candle',
          update: { kind: 'candle', symbol: key, candle: { ...currentBar }, eventTime: tick.timeMs, receivedAt: Date.now() },
        });
      }
    },
    onError(error) {
      if (!stopped) publish({ channel: 'candle', error });
    },
  });

  const seedStartedAt = Date.now();
  void getOandaCandles(pair, interval, 2, 'M').then(bars => {
    if (stopped) return;
    if (bars.length >= 2) {
      const prev = bars.at(-2)!;
      publish({
        channel: 'candle',
        update: { kind: 'candle', symbol: key, candle: prev, eventTime: seedStartedAt - 1, receivedAt: Date.now() },
      });
    }
    const latest = bars.at(-1);
    if (latest) currentBar = { ...latest };
    for (const tick of pendingTicks) {
      if (tick.timeMs >= seedStartedAt || !currentBar) foldTick(tick);
    }
    pendingTicks = [];
    seeded = true;
    if (currentBar) {
      publish({
        channel: 'candle',
        update: { kind: 'candle', symbol: key, candle: { ...currentBar }, eventTime: Date.now(), receivedAt: Date.now() },
      });
    }
  }).catch(error => {
    if (stopped) return;
    for (const tick of pendingTicks) foldTick(tick);
    pendingTicks = [];
    seeded = true;
    if (currentBar) {
      publish({
        channel: 'candle',
        update: { kind: 'candle', symbol: key, candle: { ...currentBar }, eventTime: Date.now(), receivedAt: Date.now() },
      });
    } else {
      publish({ channel: 'candle', error: error instanceof Error ? error.message : 'Oanda candle seed failed.' });
    }
  });

  return () => {
    stopped = true;
    if (reconcileTimer) clearTimeout(reconcileTimer);
    unsubscribe();
  };
}
