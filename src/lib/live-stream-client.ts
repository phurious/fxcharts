import { isSupportedSymbol } from './instruments';
import { parseMarketKey } from './markets';
import type { Interval, Quote } from './types';
import type { StreamStatus, StreamUpdate } from './market-stream';
import { requestJson, clientAccountKey } from './client-request';
import { browserExchangeAvailable, browserExchangeClient, disposeBrowserExchanges } from './browser-exchange-client';

export type LiveStreamEvent =
  | { type: 'update'; update: StreamUpdate }
  | { type: 'status'; status: StreamStatus; error?: string }
  | { type: 'reconnected'; resetHistory?: boolean }
  | { type: 'quote-snapshot'; quote: Quote; fetchedAt: number }
  | { type: 'session'; marketState: NonNullable<import('./market-stream').MarketSnapshot['marketState']> };

type Listener = (event: LiveStreamEvent) => void;
type Topic = { symbol: string; interval: Interval | null; listeners: Set<Listener>; status: StreamStatus; error?: string };
const keyOf = (symbol: string, interval: Interval | null) => `${interval ?? 'quote'}|${symbol}`;

/** Multiplexes browser WebWorker feeds (public crypto), server SSE feeds (Oanda live ticks/candles), and REST polling fallback. */
export class LiveStreamClient {
  private topics = new Map<string, Topic>();
  private quotes = new Map<string, { quote: Quote; receivedAt: number; streamed: boolean }>();
  private timer?: ReturnType<typeof setInterval>;
  private activeRequest?: AbortController;
  private directSubscriptions = new Map<string, () => void>();
  private directFailed = new Set<string>();
  private eventSource?: EventSource;
  private streamSignature = '';
  private streamSyncTimer?: ReturnType<typeof setTimeout>;
  private streamRetryTimer?: ReturnType<typeof setTimeout>;
  private serverBackoffMs = 1_000;
  private hadServerDisconnect = false;

  private isServerStreamed(symbol: string): boolean {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return false;
    if (browserExchangeAvailable(symbol) && !this.directFailed.has(symbol)) return false;
    const market = parseMarketKey(symbol);
    return !!market && market.provider !== 'backtest';
  }

  private isDirectStreamed(symbol: string): boolean {
    return browserExchangeAvailable(symbol) && !this.directFailed.has(symbol);
  }

  subscribe(symbol: string, interval: Interval | null, listener: Listener) {
    if (!isSupportedSymbol(symbol)) throw new Error('Unsupported stream symbol');
    const key = keyOf(symbol, interval);
    let topic = this.topics.get(key);
    if (!topic) {
      topic = { symbol, interval, listeners: new Set(), status: 'connecting' };
      this.topics.set(key, topic);
    }
    topic.listeners.add(listener);
    listener({ type: 'status', status: topic.status, error: topic.error });
    this.startDirect(key, topic);
    this.scheduleServerSync();
    this.schedulePolling();
    return () => {
      topic?.listeners.delete(listener);
      if (!topic?.listeners.size) {
        this.directSubscriptions.get(key)?.();
        this.directSubscriptions.delete(key);
        this.topics.delete(key);
      }
      this.scheduleServerSync();
      this.schedulePolling();
    };
  }

  quote(symbol: string) { return this.quotes.get(symbol); }
  status(symbol: string, interval: Interval | null) { return this.topics.get(keyOf(symbol, interval))?.status; }
  transport(symbol?: string, _interval?: Interval | null) {
    if (symbol && this.isDirectStreamed(symbol)) return 'browser-ws';
    if (symbol && this.isServerStreamed(symbol)) return 'server-sse';
    return 'community-polling';
  }

  seedQuotes(quotes: Quote[], requestStartedAt: number, notify = false) {
    for (const quote of quotes) {
      if (!quote || !isSupportedSymbol(quote.symbol)) continue;
      const existing = this.quotes.get(quote.symbol);
      // Never overwrite a newer live-streamed tick with an older REST snapshot.
      if (existing?.streamed && existing.receivedAt > requestStartedAt) continue;
      this.quotes.set(quote.symbol, { quote, receivedAt: requestStartedAt, streamed: false });
      if (notify) {
        for (const listener of this.topics.get(keyOf(quote.symbol, null))?.listeners ?? []) {
          listener({ type: 'quote-snapshot', quote, fetchedAt: requestStartedAt });
        }
      }
    }
  }

  mergeQuotes(baseline: Quote[]) {
    const result = new Map(baseline.map(quote => [quote.symbol, quote]));
    for (const [symbol, value] of this.quotes) {
      if (Date.now() - value.receivedAt < 75_000) result.set(symbol, value.quote);
    }
    return [...result.values()];
  }

  private pollingTopics(): Topic[] {
    return [...this.topics.values()].filter(topic => !this.isDirectStreamed(topic.symbol) && !this.isServerStreamed(topic.symbol));
  }

  private schedulePolling() {
    const polled = this.pollingTopics();
    if (!polled.length) {
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
      this.activeRequest?.abort();
      return;
    }
    if (!this.timer) {
      void this.poll();
      this.timer = setInterval(() => void this.poll(), 15_000);
    }
  }

  private startDirect(key: string, topic: Topic) {
    if (this.directSubscriptions.has(key) || !this.isDirectStreamed(topic.symbol)) return;
    try {
      const remove = browserExchangeClient().subscribe(topic.symbol, topic.interval, event => {
        if (event.type === 'status') { this.updateStatus(topic, event.status, event.error); return; }
        const update = event.update;
        if (update.kind === 'quote') {
          this.quotes.set(update.symbol, { quote: { ...update.quote, volume: update.quote.volume ?? 0 }, receivedAt: update.receivedAt, streamed: true });
        }
        this.updateStatus(topic, update.kind === 'quote' ? 'live-quotes' : 'live');
        for (const listener of topic.listeners) listener({ type: 'update', update });
      });
      this.directSubscriptions.set(key, remove);
    } catch (cause) {
      this.directFailed.add(topic.symbol);
      if (this.isServerStreamed(topic.symbol)) {
        this.scheduleServerSync();
      } else {
        this.updateStatus(topic, 'polling', cause instanceof Error ? cause.message : 'Direct exchange stream unavailable.');
      }
    }
  }

  private scheduleServerSync() {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    if (this.streamSyncTimer) return;
    this.streamSyncTimer = setTimeout(() => {
      this.streamSyncTimer = undefined;
      this.syncServerStream();
    }, 20);
  }

  private closeServerStream() {
    if (this.streamRetryTimer) {
      clearTimeout(this.streamRetryTimer);
      this.streamRetryTimer = undefined;
    }
    if (this.eventSource) {
      this.eventSource.onmessage = null;
      this.eventSource.onerror = null;
      this.eventSource.close();
      this.eventSource = undefined;
    }
    this.streamSignature = '';
  }

  private syncServerStream() {
    const serverTopics = [...this.topics.values()].filter(topic => topic.listeners.size > 0 && this.isServerStreamed(topic.symbol));
    const quoteSymbols = [...new Set(serverTopics.filter(topic => topic.interval === null).map(topic => topic.symbol))].slice(0, 64).sort();
    const candleSpecs = [...new Set(serverTopics.filter((topic): topic is Topic & { interval: Interval } => topic.interval !== null).map(topic => `${topic.symbol}|${topic.interval}`))].slice(0, 16).sort();

    if (!quoteSymbols.length && !candleSpecs.length) {
      this.closeServerStream();
      this.hadServerDisconnect = false;
      return;
    }

    const signature = `q:${quoteSymbols.join(',')};c:${candleSpecs.join(',')}`;
    if (signature === this.streamSignature && this.eventSource && this.eventSource.readyState !== EventSource.CLOSED) {
      return;
    }

    this.closeServerStream();
    this.streamSignature = signature;

    const params = new URLSearchParams();
    if (candleSpecs.length && quoteSymbols.length) {
      const sep = candleSpecs[0].lastIndexOf('|');
      params.set('channel', 'both');
      params.set('symbol', candleSpecs[0].slice(0, sep));
      params.set('interval', candleSpecs[0].slice(sep + 1));
      params.set('symbols', quoteSymbols.join(','));
      params.set('candles', candleSpecs.join(','));
    } else if (candleSpecs.length) {
      const sep = candleSpecs[0].lastIndexOf('|');
      params.set('channel', 'candles');
      params.set('symbol', candleSpecs[0].slice(0, sep));
      params.set('interval', candleSpecs[0].slice(sep + 1));
      params.set('candles', candleSpecs.join(','));
    } else {
      params.set('channel', 'quotes');
      params.set('symbols', quoteSymbols.join(','));
    }

    const es = new EventSource('/api/market-stream?' + params.toString());
    this.eventSource = es;

    es.onmessage = ev => {
      if (this.eventSource !== es) return;
      let message: {
        type?: string;
        symbol?: string;
        interval?: Interval | null;
        status?: StreamStatus;
        error?: string;
        update?: StreamUpdate;
      };
      try {
        message = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (message.type === 'connected') {
        this.serverBackoffMs = 1_000;
        if (this.hadServerDisconnect) {
          this.hadServerDisconnect = false;
          for (const topic of serverTopics) {
            for (const listener of topic.listeners) listener({ type: 'reconnected' });
          }
        }
        return;
      }

      if (message.type === 'update' && message.update) {
        const update = message.update;
        this.serverBackoffMs = 1_000;
        if (update.kind === 'quote') {
          this.quotes.set(update.symbol, { quote: { ...update.quote, volume: update.quote.volume ?? 0 }, receivedAt: update.receivedAt, streamed: true });
          const topic = this.topics.get(keyOf(update.symbol, null));
          if (topic) {
            this.updateStatus(topic, 'live');
            for (const listener of topic.listeners) listener({ type: 'update', update });
          }
        } else {
          const iv = message.interval ?? null;
          if (iv) {
            const topic = this.topics.get(keyOf(update.symbol, iv));
            if (topic) {
              this.updateStatus(topic, 'live');
              for (const listener of topic.listeners) listener({ type: 'update', update });
            }
          } else {
            for (const topic of this.topics.values()) {
              if (topic.symbol === update.symbol && topic.interval !== null) {
                this.updateStatus(topic, 'live');
                for (const listener of topic.listeners) listener({ type: 'update', update });
              }
            }
          }
        }
        return;
      }

      if (message.type === 'status' && typeof message.symbol === 'string' && typeof message.status === 'string') {
        const topic = this.topics.get(keyOf(message.symbol, message.interval ?? null));
        if (topic) this.updateStatus(topic, message.status, message.error);
      }
    };

    es.onerror = () => {
      if (this.eventSource !== es) return;
      this.hadServerDisconnect = true;
      for (const topic of this.topics.values()) {
        if (this.isServerStreamed(topic.symbol)) {
          this.updateStatus(topic, 'reconnecting', 'Reconnecting live stream…');
        }
      }
      this.closeServerStream();
      const delay = this.serverBackoffMs;
      this.serverBackoffMs = Math.min(5_000, this.serverBackoffMs * 2);
      this.streamRetryTimer = setTimeout(() => {
        this.streamRetryTimer = undefined;
        this.syncServerStream();
      }, delay);
    };
  }

  private updateStatus(topic: Topic, status: StreamStatus, error?: string) {
    if (topic.status === status && topic.error === error) return;
    topic.status = status;
    topic.error = error;
    for (const listener of topic.listeners) listener({ type: 'status', status, error });
  }

  private async poll() {
    if (this.activeRequest) return;
    const polled = this.pollingTopics();
    if (!polled.length) return;
    const controller = new AbortController();
    this.activeRequest = controller;
    const symbols = [...new Set(polled.filter(topic => topic.interval === null).map(topic => topic.symbol))];
    try {
      if (symbols.length) {
        const data = await requestJson<{ quotes: Quote[] }>(
          '/api/market?' + new URLSearchParams({ quotesOnly: '1', mode: 'live', symbol: symbols[0], interval: '1', symbols: symbols.join(',') }),
          { signal: controller.signal },
        );
        if (Array.isArray(data.quotes)) this.seedQuotes(data.quotes, Date.now(), true);
      }
      for (const topic of polled) this.updateStatus(topic, 'polling');
    } catch (cause) {
      if (!controller.signal.aborted) {
        for (const topic of polled) {
          this.updateStatus(topic, 'offline', cause instanceof Error ? cause.message : 'Public market feed unavailable.');
        }
      }
    } finally {
      if (this.activeRequest === controller) this.activeRequest = undefined;
    }
  }

  dispose(_reason?: string, _preserve?: boolean) {
    this.activeRequest?.abort();
    if (this.timer) clearInterval(this.timer);
    if (this.streamSyncTimer) clearTimeout(this.streamSyncTimer);
    this.closeServerStream();
    for (const remove of this.directSubscriptions.values()) remove();
    this.directSubscriptions.clear();
    this.directFailed.clear();
    disposeBrowserExchanges();
    this.activeRequest = undefined;
    this.timer = undefined;
    this.streamSyncTimer = undefined;
    this.hadServerDisconnect = false;
    this.topics.clear();
    this.quotes.clear();
  }
}

let client: LiveStreamClient | undefined, clientScope: string | undefined;
export function liveStreamClient() {
  const scope = clientAccountKey();
  if (clientScope !== scope) {
    client?.dispose();
    client = undefined;
    clientScope = scope;
  }
  return client ??= new LiveStreamClient();
}
