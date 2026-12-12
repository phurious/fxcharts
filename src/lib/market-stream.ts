import { DELTA_INSTRUMENTS, LIVE_INSTRUMENTS, instrument } from './instruments';
import { intervalMinutes, intervalStart } from './timeframes';
import type { Candle, Interval, Quote } from './types';
import { BINANCE_TIMEFRAMES, browserCryptoMarket, browserCryptoStreamUrl, decodeBrowserQuote } from './browser-crypto-data';
import { timeframeCode } from './timeframes';
import { deltaOptionNativeSymbol, marketExpired } from './markets';

export type StreamProvider = 'kraken' | 'delta' | 'delta-global' | 'binance' | 'binanceusdm';
export type StreamStatus = 'connecting' | 'live' | 'live-quotes' | 'reconnecting' | 'offline' | 'polling' | 'expired';
export type MarketSnapshot = { candles: Candle[]; quotes: Quote[]; fetchedAt: number; mode: 'demo' | 'live'; candleSource?: 'exchange' | 'archive'; historyStorage?: 'disabled'; provider?: string; pollingSeconds?: number; marketState?: { open: boolean; nextOpen: string; nextClose: string; asOf: string; feed: string }; market?: import('./markets').MarketRef; history?: import('./history').HistoryInfo; aggregation?: { sourceInterval: Interval; interval: Interval } };
export type StreamUpdate = { symbol: string; eventTime: number; receivedAt: number } & ({ kind: 'quote'; quote: Omit<Quote, 'volume'> & { volume?: number } } | { kind: 'candle'; candle: Candle });
export const STREAM_URLS = { kraken: 'wss://ws.kraken.com/v2', delta: 'wss://public-socket.india.delta.exchange', 'delta-global': 'wss://socket.delta.exchange', binance: browserCryptoStreamUrl('binance'), binanceusdm: browserCryptoStreamUrl('binanceusdm') };
const DELTA_RESOLUTIONS: Record<string, string> = { '1': '1m', '5': '5m', '15': '15m', '60': '1h', '240': '4h', '1440': '1d' };
export function nativeCandleStream(provider: StreamProvider, interval: Interval) { return provider === 'binance' || provider === 'binanceusdm' ? Object.hasOwn(BINANCE_TIMEFRAMES,timeframeCode(interval)) : provider === 'delta' || provider === 'delta-global' ? !!DELTA_RESOLUTIONS[interval] : ['1', '5', '15', '30', '60', '240', '1440', '10080'].includes(interval); }
export function deltaStreamSymbol(symbol: string): string | null {
  const item = instrument(symbol), market = item.market;
  if (!market) return item.deltaSymbol ?? null;
  if (!['delta-india', 'delta'].includes(market.provider)) return null;
  const native = market.nativeId ?? deltaOptionNativeSymbol(market);
  return native && /^[A-Z0-9_.-]{1,100}$/.test(native) ? native : null;
}
export const symbolExpired = (symbol: string, now = Date.now()) => marketExpired(instrument(symbol).market, now);
export const optionSymbol = (symbol: string) => instrument(symbol).market?.type === 'option';
const krakenPairs = new Map(LIVE_INSTRUMENTS.map(item => [`${item.short}/USD`, item.symbol]));
const deltaPairs = new Map(DELTA_INSTRUMENTS.map(item => [item.deltaSymbol, item.symbol]));

export function streamSubscriptions(provider: StreamProvider, symbol: string, interval: Interval): object[] {
  if (provider === 'binance' || provider === 'binanceusdm') return streamTopicMessages(provider,[{symbol,interval:null},{symbol,interval}]);
  const selected = instrument(symbol);
  if (provider === 'kraken') return [
    { method: 'subscribe', params: { channel: 'ticker', symbol: [...krakenPairs.keys()], event_trigger: 'bbo', snapshot: true } },
    ...(selected.pair && nativeCandleStream(provider, interval) ? [{ method: 'subscribe', params: { channel: 'ohlc', symbol: [`${selected.short}/USD`], interval: intervalMinutes(interval), snapshot: true } }] : []),
  ];
  return [
    { type: 'enable_heartbeat' },
    { type: 'subscribe', payload: { channels: [{ name: 'ticker', symbols: [...deltaPairs.keys()] }, ...(selected.deltaSymbol && nativeCandleStream(provider, interval) ? [{ name: `candlestick_${DELTA_RESOLUTIONS[interval]}`, symbols: [selected.deltaSymbol] }] : [])] } },
  ];
}

export type StreamTopic = { symbol: string; interval: Interval | null };
export function nativeStreamProvider(symbol: string): StreamProvider | null {
  const direct = browserCryptoMarket(symbol);
  if (direct) return direct.provider;
  const value = instrument(symbol);
  if(value.market?.type==='option'&&!value.market.expiry)return null;
  if (deltaStreamSymbol(symbol)) return value.market?.provider === 'delta' ? 'delta-global' : 'delta';
  return value.market ? null : value.deltaSymbol ? 'delta' : value.pair ? 'kraken' : null;
}
/** Incremental subscriptions: changing a chart never requires a new socket. */
export function streamTopicMessages(provider: StreamProvider, topics: StreamTopic[], subscribe = true): object[] {
  if (provider === 'binance' || provider === 'binanceusdm') {
    const params = topics.flatMap(topic => {
      const selected = browserCryptoMarket(topic.symbol);
      return selected?.provider === provider && (topic.interval === null || nativeCandleStream(provider,topic.interval)) ? [selected.ticker.toLowerCase() + (topic.interval === null ? '@ticker' : '@kline_' + timeframeCode(topic.interval))] : [];
    });
    return params.length ? [{method:subscribe?'SUBSCRIBE':'UNSUBSCRIBE',params:[...new Set(params)],id:++binanceSubscriptionId}] : [];
  }
  if (provider === 'kraken') {
    const quotes = topics.filter(t => t.interval === null).map(t => `${instrument(t.symbol).short}/USD`);
    return [
      ...(quotes.length ? [{ method: subscribe ? 'subscribe' : 'unsubscribe', params: { channel: 'ticker', symbol: quotes, ...(subscribe ? { event_trigger: 'bbo', snapshot: true } : {}) } }] : []),
      ...topics.filter(t => t.interval !== null && nativeCandleStream(provider, t.interval)).map(t => ({ method: subscribe ? 'subscribe' : 'unsubscribe', params: { channel: 'ohlc', symbol: [`${instrument(t.symbol).short}/USD`], interval: intervalMinutes(t.interval!), ...(subscribe ? { snapshot: true } : {}) } })),
    ];
  }
  const groups = new Map<string, string[]>();
  for (const topic of topics) {
    if (topic.interval !== null && !nativeCandleStream(provider, topic.interval)) continue;
    const name = topic.interval === null ? 'ticker' : `candlestick_${DELTA_RESOLUTIONS[topic.interval]}`;
    const native = deltaStreamSymbol(topic.symbol);
    if (!native || subscribe && symbolExpired(topic.symbol)) continue;
    const symbols = groups.get(name) ?? []; if (!symbols.includes(native)) symbols.push(native); groups.set(name, symbols);
  }
  return groups.size ? [{ type: subscribe ? 'subscribe' : 'unsubscribe', payload: { channels: [...groups].map(([name, symbols]) => ({ name, symbols })) } }] : [];
}
let binanceSubscriptionId = 0;

function numeric(value: unknown): number {
  return typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
}
function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function candleValid(candle: Candle, interval: Interval, allowZero = false) {
  return Object.values(candle).every(Number.isFinite) && candle.time > 0 && intervalStart(candle.time, interval) === candle.time && candle.volume >= 0 && (allowZero ? candle.low >= 0 : candle.low > 0) && candle.high >= Math.max(candle.open, candle.close) && candle.low <= Math.min(candle.open, candle.close);
}
function quoteValid(quote: Omit<Quote, 'volume'> & { volume?: number }, allowZero = false) {
  const minimum = Math.min(quote.price, quote.open, quote.low);
  return [quote.price, quote.open, quote.high, quote.low, quote.change].every(Number.isFinite) && (allowZero ? minimum >= 0 : minimum > 0) && quote.high >= quote.low && (quote.volume === undefined || Number.isFinite(quote.volume) && quote.volume >= 0);
}
function spread(bid: unknown, ask: unknown) {
  const buy = numeric(bid), sell = numeric(ask);
  return { ...(Number.isFinite(buy) && buy > 0 ? { bid: buy } : {}), ...(Number.isFinite(sell) && sell > 0 ? { ask: sell } : {}) };
}

export function decodeStreamMessage(provider: StreamProvider, message: unknown, selectedSymbol: string, interval: Interval, receivedAt = Date.now()): StreamUpdate[] {
  if (provider === 'binance' || provider === 'binanceusdm') {
    const wrapper = object(message), body = object(wrapper?.data) ?? wrapper, selected = browserCryptoMarket(selectedSymbol);
    if (!body || selected?.provider !== provider || body.s !== selected.ticker) return [];
    const eventTime = numeric(body.E);
    if (!Number.isFinite(eventTime) || eventTime <= 0 || eventTime > receivedAt + 60000 || receivedAt - eventTime > 45000) return [];
    if (body.e === '24hrTicker') {
      try {
        const quote = decodeBrowserQuote(selectedSymbol,{symbol:body.s,lastPrice:body.c,openPrice:body.o,highPrice:body.h,lowPrice:body.l,volume:body.v,priceChangePercent:body.P,bidPrice:body.b,askPrice:body.a});
        return [{kind:'quote',symbol:selectedSymbol,quote,eventTime,receivedAt}];
      } catch { return []; }
    }
    const row = object(body.k);
    if (body.e !== 'kline' || !row || row.s !== selected.ticker || row.i !== timeframeCode(interval)) return [];
    const candle = {time:numeric(row.t)/1000,open:numeric(row.o),high:numeric(row.h),low:numeric(row.l),close:numeric(row.c),volume:numeric(row.v)};
    return candleValid(candle,interval) && candle.time <= receivedAt/1000+60 ? [{kind:'candle',symbol:selectedSymbol,candle,eventTime,receivedAt}] : [];
  }
  const body = object(message);
  if (!body) return [];
  const channel = provider === 'kraken' ? body.channel : body.type;
  const rows = provider === 'kraken' ? body.data : channel === 'ticker' ? body.d : [body];
  if (!Array.isArray(rows)) return [];
  const updates: StreamUpdate[] = [];
  for (const entry of rows) {
    const row = object(entry);
    if (!row) continue;
    const native = String(row.s ?? row.sy ?? row.symbol ?? body.sy ?? body.symbol);
    const symbol = provider === 'kraken' ? krakenPairs.get(String(row.symbol)) : native === deltaStreamSymbol(selectedSymbol) ? selectedSymbol : deltaPairs.get(native);
    if (!symbol || symbolExpired(symbol, receivedAt)) continue;
    const eventTime = provider === 'kraken' ? Date.parse(String(channel === 'ohlc' ? body.timestamp ?? row.timestamp : row.timestamp ?? body.timestamp)) : numeric(row.ts ?? body.ts) / 1000;
    if (!Number.isFinite(eventTime) || eventTime <= 0 || eventTime > receivedAt + 60000) continue;
    if (channel === 'ticker') {
      if (receivedAt - eventTime > 45000) continue;
      const ohlc = Array.isArray(row.ohlc) ? row.ohlc : [];
      const price = numeric(provider === 'kraken' ? row.last : ohlc[3]);
      const open = provider === 'kraken' ? price - numeric(row.change) : numeric(ohlc[0]);
      const book = Array.isArray(row.q) ? row.q : [];
      const quote = { symbol, price, open, high: numeric(provider === 'kraken' ? row.high : ohlc[1]), low: numeric(provider === 'kraken' ? row.low : ohlc[2]), change: provider === 'kraken' ? numeric(row.change_pct) : open > 0 ? (price / open - 1) * 100 : 0, changeAvailable: open > 0, ...(provider === 'kraken' ? { volume: numeric(row.volume), ...spread(row.bid, row.ask) } : spread(book[2], book[0])) };
      if (quoteValid(quote, optionSymbol(symbol))) updates.push({ kind: 'quote', symbol, eventTime, receivedAt, quote });
    } else if (symbol === selectedSymbol && (channel === 'ohlc' || channel === `candlestick_${DELTA_RESOLUTIONS[interval]}`)) {
      if (provider === 'kraken' && numeric(row.interval) !== intervalMinutes(interval)) continue;
      const candle = { time: provider === 'kraken' ? Date.parse(String(row.interval_begin)) / 1000 : numeric(row.cst) / 1000000, open: numeric(provider === 'kraken' ? row.open : row.o), high: numeric(provider === 'kraken' ? row.high : row.h), low: numeric(provider === 'kraken' ? row.low : row.l), close: numeric(provider === 'kraken' ? row.close : row.c), volume: numeric(provider === 'kraken' ? row.volume : row.v) };
      if (candleValid(candle, interval, optionSymbol(symbol))) updates.push({ kind: 'candle', symbol, eventTime, receivedAt, candle });
    }
  }
  return updates;
}

export function streamUpdateKey(update: StreamUpdate) {
  return update.kind === 'quote' ? `quote:${update.symbol}` : `candle:${update.symbol}:${update.candle.time}`;
}
export function acceptStreamUpdate(previous: StreamUpdate | undefined, incoming: StreamUpdate) {
  if (!previous) return true;
  if (incoming.eventTime < previous.eventTime) return false;
  return JSON.stringify(incoming.kind === 'quote' ? incoming.quote : incoming.candle) !== JSON.stringify(previous.kind === 'quote' ? previous.quote : previous.candle);
}

export function applyStreamUpdate(snapshot: MarketSnapshot, update: StreamUpdate, selectedSymbol: string): MarketSnapshot {
  if (update.kind === 'quote') {
    const previous = snapshot.quotes.find(quote => quote.symbol === update.symbol);
    const quote = { ...previous, ...update.quote, volume: update.quote.volume ?? previous?.volume ?? 0 };
    const quotes = previous ? snapshot.quotes.map(item => item.symbol === update.symbol ? quote : item) : [...snapshot.quotes, quote];
    return { ...snapshot, quotes, fetchedAt: update.symbol === selectedSymbol ? Math.max(snapshot.fetchedAt, update.receivedAt) : snapshot.fetchedAt };
  }
  if (update.symbol !== selectedSymbol) return snapshot;
  const candles = new Map(snapshot.candles.map(candle => [candle.time, candle]));
  candles.set(update.candle.time, update.candle);
  return { ...snapshot, candles: [...candles.values()].sort((a, b) => a.time - b.time), fetchedAt: Math.max(snapshot.fetchedAt, update.receivedAt) };
}

export function mergeMarketSnapshot(snapshot: MarketSnapshot, updates: Iterable<StreamUpdate>, selectedSymbol: string, requestStartedAt: number, now = Date.now()) {
  let merged = snapshot;
  for (const update of updates) {
    // The REST provider may return a cached snapshot. Retain recent stream
    // observations and every update received while that request was pending.
    if (update.receivedAt >= requestStartedAt || now - update.receivedAt < 45000) merged = applyStreamUpdate(merged, update, selectedSymbol);
  }
  return merged;
}
