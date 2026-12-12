import { isSupportedSymbol } from './instruments';
import type { Interval, Quote } from './types';
import type { StreamStatus, StreamUpdate } from './market-stream';
import { requestJson, clientAccountKey } from './client-request';
import { browserExchangeAvailable, browserExchangeClient, disposeBrowserExchanges } from './browser-exchange-client';

export type LiveStreamEvent = { type: 'update'; update: StreamUpdate } | { type: 'status'; status: StreamStatus; error?: string } | { type: 'reconnected'; resetHistory?: boolean } | { type: 'quote-snapshot'; quote: Quote; fetchedAt: number } | { type: 'session'; marketState: NonNullable<import('./market-stream').MarketSnapshot['marketState']> };
type Listener = (event: LiveStreamEvent) => void;
type Topic = { symbol: string; interval: Interval | null; listeners: Set<Listener>; status: StreamStatus; error?: string };
const keyOf = (symbol: string, interval: Interval | null) => `${interval ?? 'quote'}|${symbol}`;

/** Community edition: one public-crypto polling cycle per browser tab. */
export class LiveStreamClient {
  private topics = new Map<string, Topic>();
  private quotes = new Map<string, { quote: Quote; receivedAt: number; streamed: boolean }>();
  private timer?: ReturnType<typeof setInterval>;
  private activeRequest?: AbortController;
  private directSubscriptions = new Map<string, () => void>();

  subscribe(symbol: string, interval: Interval | null, listener: Listener) {
    if (!isSupportedSymbol(symbol)) throw new Error('Unsupported stream symbol');
    const key = keyOf(symbol, interval);
    let topic = this.topics.get(key);
    if (!topic) { topic = { symbol, interval, listeners: new Set(), status: 'connecting' }; this.topics.set(key, topic); }
    topic.listeners.add(listener);
    listener({ type: 'status', status: topic.status, error: topic.error });
    this.startDirect(key, topic);
    this.schedule();
    return () => { topic?.listeners.delete(listener); if (!topic?.listeners.size) { this.directSubscriptions.get(key)?.(); this.directSubscriptions.delete(key); this.topics.delete(key); } this.schedule(); };
  }

  quote(symbol: string) { return this.quotes.get(symbol); }
  status(symbol: string, interval: Interval | null) { return this.topics.get(keyOf(symbol, interval))?.status; }
  transport(_symbol?: string, _interval?: Interval | null) { return 'community-polling'; }

  seedQuotes(quotes: Quote[], requestStartedAt: number, notify = false) {
    for (const quote of quotes) {
      if (!quote || !isSupportedSymbol(quote.symbol)) continue;
      this.quotes.set(quote.symbol, { quote, receivedAt: requestStartedAt, streamed: false });
      if (notify) for (const listener of this.topics.get(keyOf(quote.symbol, null))?.listeners ?? []) listener({ type: 'quote-snapshot', quote, fetchedAt: requestStartedAt });
    }
  }

  mergeQuotes(baseline: Quote[]) {
    const result = new Map(baseline.map(quote => [quote.symbol, quote]));
    for (const [symbol, value] of this.quotes) if (Date.now() - value.receivedAt < 75_000) result.set(symbol, value.quote);
    return [...result.values()];
  }

  private schedule() {
    if (!this.topics.size) { if (this.timer) clearInterval(this.timer); this.timer = undefined; this.activeRequest?.abort(); return; }
    if (!this.timer) { void this.poll(); this.timer = setInterval(() => void this.poll(), 15_000); }
  }
  private startDirect(key: string, topic: Topic) {
    if (this.directSubscriptions.has(key) || !browserExchangeAvailable(topic.symbol)) return;
    try {
      const remove = browserExchangeClient().subscribe(topic.symbol, topic.interval, event => {
        if (event.type === 'status') { this.updateStatus(topic, event.status, event.error); return; }
        const update = event.update;
        if (update.kind === 'quote') this.quotes.set(update.symbol, { quote: { ...update.quote, volume: update.quote.volume ?? 0 }, receivedAt: update.receivedAt, streamed: true });
        this.updateStatus(topic, update.kind === 'quote' ? 'live-quotes' : 'live');
        for (const listener of topic.listeners) listener({ type: 'update', update });
      });
      this.directSubscriptions.set(key, remove);
    } catch (cause) { this.updateStatus(topic, 'polling', cause instanceof Error ? cause.message : 'Direct exchange stream unavailable.'); }
  }
  private updateStatus(topic: Topic, status: StreamStatus, error?: string) {
    topic.status = status; topic.error = error; for (const listener of topic.listeners) listener({ type: 'status', status, error });
  }
  private async poll() {
    if (this.activeRequest) return; const controller = new AbortController(); this.activeRequest = controller;
    const symbols = [...new Set([...this.topics.values()].filter(topic => topic.interval === null).map(topic => topic.symbol))];
    try {
      if (symbols.length) {
        const data = await requestJson<{ quotes: Quote[] }>('/api/market?' + new URLSearchParams({ quotesOnly: '1', mode: 'live', symbol: symbols[0], interval: '1', symbols: symbols.join(',') }), { signal: controller.signal });
        if (Array.isArray(data.quotes)) this.seedQuotes(data.quotes, Date.now(), true);
      }
      for (const topic of this.topics.values()) this.updateStatus(topic, 'polling');
    } catch (cause) {
      if (!controller.signal.aborted) for (const topic of this.topics.values()) this.updateStatus(topic, 'offline', cause instanceof Error ? cause.message : 'Public market feed unavailable.');
    } finally { if (this.activeRequest === controller) this.activeRequest = undefined; }
  }
  dispose(_reason?: string, _preserve?: boolean) { this.activeRequest?.abort(); if (this.timer) clearInterval(this.timer); for (const remove of this.directSubscriptions.values()) remove(); this.directSubscriptions.clear(); disposeBrowserExchanges(); this.activeRequest = undefined; this.timer = undefined; this.topics.clear(); this.quotes.clear(); }
}

let client: LiveStreamClient | undefined, clientScope: string | undefined;
export function liveStreamClient() { const scope = clientAccountKey(); if (clientScope !== scope) { client?.dispose(); client = undefined; clientScope = scope; } return client ??= new LiveStreamClient(); }
