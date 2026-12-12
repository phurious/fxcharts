import { resolveExchangeMarket, decodeExchangeCandles, decodeExchangeQuote, TIMEFRAMES } from './exchange-data';
import { intervalMinutes } from '../lib/timeframes';
import { parseMarketKey, marketExpired } from '../lib/markets';
import { intervalStart, sourceInterval, timeframeCode } from '../lib/timeframes';
import type { Interval } from '../lib/types';
import type { StreamUpdate } from '../lib/market-stream';
type Message = { channel: 'ticker' | 'candle'; update?: StreamUpdate; error?: string; polling?: boolean; expired?:boolean };
type Session = { listeners: Set<(message: Message) => void>; last?: Message; stopped: boolean; release?: () => void; unwatch?:()=>Promise<unknown>; expiryTimer?:ReturnType<typeof setTimeout>; closeTimer?:ReturnType<typeof setTimeout> };
const root = globalThis as typeof globalThis & { firstchartviewStreamSessions?: Map<string, Session> };
const sessions = root.firstchartviewStreamSessions ??= new Map<string, Session>();
export function subscribeExchange(key: string, interval: Interval | null, listener: (message: Message) => void) {
  const market = parseMarketKey(key);
  if (!market) throw new Error('Invalid stream market.');
  const channel = interval ? 'candle' : 'ticker', sessionKey = key + '|' + (interval ?? 'ticker');
  let session = sessions.get(sessionKey);
  if (!session) {
    if (sessions.size >= 128) throw new Error('Too many active market streams.');
    session = { listeners: new Set(), stopped: false }; sessions.set(sessionKey, session);
    const current = session;
    const publish = (message: Message) => {
      if (current.stopped) return;
      if (message.update && current.last?.update) {
        const payload = message.update.kind === 'quote' ? message.update.quote : message.update.candle;
        const previous = current.last.update.kind === 'quote' ? current.last.update.quote : current.last.update.candle;
        if (JSON.stringify(payload) === JSON.stringify(previous) && message.update.receivedAt - current.last.update.receivedAt < 1000) return;
      }
      current.last = message; for (const subscriber of current.listeners) subscriber(message);
    };
    void (async () => {
      while(!current.stopped){
      try {
        const handle = await resolveExchangeMarket(key,true); current.release = handle.release;
        if (current.stopped) { handle.release(); return; }
        const expire=()=>{if(!marketExpired(handle.reference)){current.expiryTimer=setTimeout(expire,Math.min(2147483647,Math.max(1,handle.reference.expiry!-Date.now())));current.expiryTimer.unref?.();return;}publish({channel,expired:true});current.stopped=true;void current.unwatch?.().catch(()=>{});current.release?.();current.release=undefined;};
        if(marketExpired(handle.reference)){expire();return;}
        clearTimeout(current.expiryTimer);
        if(handle.reference.type==='option'&&handle.reference.expiry){current.expiryTimer=setTimeout(expire,Math.min(2147483647,Math.max(1,handle.reference.expiry-Date.now())));current.expiryTimer.unref?.();}
        const method = interval ? 'watchOHLCV' : 'watchTicker';
        if (!handle.exchange.has[method] || interval && sourceInterval(handle.exchange.timeframes, interval) !== interval) { publish({ channel, polling: true }); return; }
        const unwatch=interval?'unWatchOHLCV':'unWatchTicker';
        if(handle.exchange.has[unwatch])current.unwatch=()=>interval?handle.exchange.unWatchOHLCV(market.exchangeSymbol,timeframeCode(interval)):handle.exchange.unWatchTicker(market.exchangeSymbol);
        while (!current.stopped) {
          try {
            const now = Date.now();
            if (interval) {
              const rows = await handle.exchange.watchOHLCV(market.exchangeSymbol, timeframeCode(interval));
              if(current.stopped||marketExpired(handle.reference))return;
              const candle = decodeExchangeCandles(rows,market.type==='option').at(-1)!;
              if (intervalStart(candle.time, interval) !== candle.time || candle.time > Date.now() / 1000 + 60) throw new Error('Invalid streamed candle timestamp.');
              publish({ channel, update: { kind: 'candle', symbol: key, candle, eventTime: Date.now(), receivedAt: Date.now() } });
            } else {
              const ticker = await handle.exchange.watchTicker(market.exchangeSymbol);
              if(current.stopped||marketExpired(handle.reference))return;
              publish({ channel, update: { kind: 'quote', symbol: key, quote: decodeExchangeQuote(key, ticker), eventTime: Date.now(), receivedAt: Date.now() } });
            }
            // Defensive floor for adapters that immediately return an unchanged cache.
            if (Date.now() - now < 25) await new Promise(resolve => setTimeout(resolve, 25));
          } catch (error) { if (!current.stopped) { publish({ channel, error: error instanceof Error ? error.message : 'Exchange stream failed.' }); await new Promise(resolve => setTimeout(resolve, 2000)); } }
        }
      } catch (error) { publish({ channel, error: error instanceof Error ? error.message : 'Exchange connection failed.' }); }
      finally { current.release?.(); current.release=undefined;current.unwatch=undefined; }
      // A transient market-discovery failure must recover without requiring
      // the user to switch symbols or recreate the watchlist subscription.
      if(!current.stopped)await new Promise(resolve=>setTimeout(resolve,2000));
      }
    })();
  }
  if(session.closeTimer){clearTimeout(session.closeTimer);session.closeTimer=undefined;}
  session.listeners.add(listener);
  if (session.last) listener(session.last);
  const current = session;
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size&&!current.closeTimer) {
      current.closeTimer=setTimeout(()=>{if(current.listeners.size)return;current.stopped=true;clearTimeout(current.expiryTimer);if(sessions.get(sessionKey)===current)sessions.delete(sessionKey);void current.unwatch?.().catch(()=>{});current.release?.();},500);
      current.closeTimer.unref?.();
    }
  };
}
