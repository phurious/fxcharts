import { subscribeExchange } from '@/server/exchange-stream';
import { isInterval } from '@/lib/timeframes';
import { parseMarketKey } from '@/lib/markets';
import { isSupportedSymbol } from '@/lib/instruments';
import { errorResponse } from '@/server/http';
import { registerStreamShutdown } from '@/server/stream-shutdown';
import type { Interval } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type CandleTopic = { symbol: string; interval: Interval };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const selected = params.get('symbol') ?? '';
  const interval = params.get('interval') ?? '60';
  const channel = params.get('channel') ?? 'both';
  const symbols = [...new Set([...(selected && channel !== 'candles' ? [selected] : []), ...(params.get('symbols') ?? '').split(',').filter(Boolean)])];

  const rawCandles = (params.get('candles') ?? '').split(',').filter(Boolean);
  const candleTopics: CandleTopic[] = [];
  if (channel !== 'quotes') {
    if (rawCandles.length) {
      const seen = new Set<string>();
      for (const entry of rawCandles) {
        const sep = entry.lastIndexOf('|');
        if (sep < 1) return errorResponse(new Error('Invalid stream candle topic.'));
        const sym = entry.slice(0, sep), iv = entry.slice(sep + 1);
        if (!isSupportedSymbol(sym) || !parseMarketKey(sym) || !isInterval(iv)) {
          return errorResponse(new Error('Invalid stream candle selection.'));
        }
        const topicKey = `${sym}|${iv}`;
        if (!seen.has(topicKey)) {
          seen.add(topicKey);
          candleTopics.push({ symbol: sym, interval: iv });
        }
      }
    } else {
      if (!selected || !isInterval(interval) || !isSupportedSymbol(selected)) {
        return errorResponse(new Error('Invalid stream selection.'));
      }
      if (parseMarketKey(selected)) candleTopics.push({ symbol: selected, interval });
    }
  }

  if (
    !['both', 'quotes', 'candles'].includes(channel) ||
    (channel !== 'candles' && (!symbols.length || symbols.length > 64 || symbols.some(symbol => !isSupportedSymbol(symbol)))) ||
    (channel !== 'quotes' && (!candleTopics.length || candleTopics.length > 16))
  ) {
    return errorResponse(new Error('Invalid stream selection.'));
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const removers: (() => void)[] = [];
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let unregisterShutdown = () => {};
      const send = (message: object) => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode('data: ' + JSON.stringify(message) + '\n\n'));
          } catch {
            cleanup();
          }
        }
      };
      cleanup = () => {
        if (closed) return;
        closed = true;
        unregisterShutdown();
        if (heartbeat) clearInterval(heartbeat);
        for (const remove of removers) remove();
        request.signal.removeEventListener('abort', cleanup);
        try { controller.close(); } catch { /* Already cancelled. */ }
      };
      request.signal.addEventListener('abort', cleanup, { once: true });

      try {
        // Immediate SSE comment + connected frame flush headers in causal order before replayed updates.
        controller.enqueue(encoder.encode(': connected\n\n'));
        send({ type: 'connected', symbol: selected || symbols[0] || candleTopics[0]?.symbol || '' });

        if (channel !== 'candles') {
          for (const symbol of symbols.filter(sym => !!parseMarketKey(sym))) {
            let symbolLive = false, lastStatus = '', lastError: string | undefined;
            removers.push(subscribeExchange(symbol, null, message => {
              if (message.update) {
                symbolLive = true;
                send({ type: 'update', symbol, interval: null, update: message.update });
              }
              const status = message.expired ? 'expired' : message.error ? 'reconnecting' : symbolLive ? 'live' : message.polling ? 'polling' : 'connecting';
              if (status !== lastStatus || message.error !== lastError) {
                lastStatus = status;
                lastError = message.error;
                send({ type: 'status', symbol, interval: null, status, error: message.error });
              }
            }));
          }
        }

        if (channel !== 'quotes') {
          for (const topic of candleTopics) {
            let topicLive = false, lastStatus = '', lastError: string | undefined;
            removers.push(subscribeExchange(topic.symbol, topic.interval, message => {
              if (message.update) {
                topicLive = true;
                send({ type: 'update', symbol: topic.symbol, interval: topic.interval, update: message.update });
              }
              if (message.error) topicLive = false;
              const status = message.expired ? 'expired' : topicLive ? 'live' : message.error ? 'reconnecting' : message.polling ? 'polling' : 'connecting';
              if (status !== lastStatus || message.error !== lastError) {
                lastStatus = status;
                lastError = message.error;
                send({ type: 'status', symbol: topic.symbol, interval: topic.interval, status, error: message.error });
              }
            }));
          }
        }

        heartbeat = setInterval(() => send({ type: 'heartbeat', time: Date.now() }), 15_000);
      } catch (error) {
        send({ type: 'status', symbol: selected, interval: null, status: 'polling', error: error instanceof Error ? error.message : 'Stream unavailable' });
      }
      if (!closed) unregisterShutdown = registerStreamShutdown(cleanup);
      if (request.signal.aborted) cleanup();
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
