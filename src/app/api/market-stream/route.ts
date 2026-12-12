import { subscribeExchange } from '@/server/exchange-stream';
import { isInterval } from '@/lib/timeframes';
import { parseMarketKey } from '@/lib/markets';
import { INTERVALS, isSupportedSymbol } from '@/lib/instruments';
import { errorResponse } from '@/server/http';
import { registerStreamShutdown } from '@/server/stream-shutdown';
import type { Interval } from '@/lib/types';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams, selected = params.get('symbol') ?? '', interval = params.get('interval') ?? '60', channel = params.get('channel') ?? 'both';
  const symbols = [...new Set([...(selected ? [selected] : []), ...(params.get('symbols') ?? '').split(',').filter(Boolean)])];
  if (!['both','quotes','candles'].includes(channel) || !symbols.length || symbols.length > (channel==='quotes'?64:33) || channel!=='quotes'&&(!selected||!isInterval(interval)) || symbols.some(symbol => !isSupportedSymbol(symbol))) return errorResponse(new Error('Invalid stream selection.'));
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false, candleLive = false, quoteLive = false, candlePolling = false;
      const removers: (() => void)[] = [];
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let unregisterShutdown = () => {};
      const send = (message: object) => { if (!closed) try { controller.enqueue(encoder.encode('data: ' + JSON.stringify(message) + '\n\n')); } catch { cleanup(); } };
      cleanup = () => { if (closed) return; closed = true; unregisterShutdown(); if (heartbeat) clearInterval(heartbeat); for (const remove of removers) remove(); request.signal.removeEventListener('abort', cleanup); try { controller.close(); } catch { /* Already cancelled. */ } };
      request.signal.addEventListener('abort', cleanup, { once: true });
      try {
        for (const symbol of symbols.filter(symbol => channel!=='candles' && !!parseMarketKey(symbol))) {
          let symbolLive=false;
          removers.push(subscribeExchange(symbol, null, message => {
            if (message.update) { send({ type: 'update', update: message.update });symbolLive=true; if (symbol === selected) quoteLive = true; }
            if(channel==='quotes')send({type:'status',symbol,status:message.expired?'expired':message.error?'reconnecting':symbolLive?'live':message.polling?'polling':'connecting',error:message.error});
            else if (symbol === selected) send({ type: 'status', symbol, status: message.expired ? 'expired' : message.error ? 'reconnecting' : candleLive ? 'live' : quoteLive && candlePolling ? 'live-quotes' : message.polling ? 'polling' : 'connecting', error: message.error });
          }));
        }
        if (channel!=='quotes' && parseMarketKey(selected)) removers.push(subscribeExchange(selected, interval as Interval, message => {
          if (message.update) { candleLive = true; send({ type: 'update', update: message.update }); }
          if (message.error) candleLive = false;
          if (message.polling) candlePolling = true;
          send({ type: 'status', symbol: selected, status: message.expired ? 'expired' : candleLive ? 'live' : message.error ? 'reconnecting' : quoteLive && candlePolling ? 'live-quotes' : message.polling ? 'polling' : 'connecting', error: message.error });
        }));
        heartbeat = setInterval(() => send({ type: 'heartbeat', time: Date.now() }), 15000);
        send({ type: 'connected', symbol: selected });
      } catch (error) { send({ type: 'status', symbol: selected, status: 'polling', error: error instanceof Error ? error.message : 'Stream unavailable' }); }
      if (!closed) unregisterShutdown = registerStreamShutdown(cleanup);
      if (request.signal.aborted) cleanup();
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' } });
}
