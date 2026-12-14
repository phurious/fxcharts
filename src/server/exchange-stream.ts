import { resolveExchangeMarket, decodeExchangeCandles, decodeExchangeQuote } from './exchange-data';
import { subscribeOandaStream } from './oanda';
import { parseMarketKey, marketExpired } from '../lib/markets';
import { intervalStart, sourceInterval, timeframeCode } from '../lib/timeframes';
import type { Candle, Interval, Quote } from '../lib/types';
import type { StreamUpdate } from '../lib/market-stream';

type Message = { channel: 'ticker' | 'candle'; update?: StreamUpdate; error?: string; polling?: boolean; expired?: boolean };
type Session = {
  listeners: Set<(message: Message) => void>;
  last?: Message;
  stopped: boolean;
  release?: () => void;
  unwatch?: () => Promise<unknown>;
  expiryTimer?: ReturnType<typeof setTimeout>;
  closeTimer?: ReturnType<typeof setTimeout>;
};

const root = globalThis as typeof globalThis & { firstchartviewStreamSessions?: Map<string, Session> };
const sessions = root.firstchartviewStreamSessions ??= new Map<string, Session>();

function sameQuote(a: Partial<Quote>, b: Partial<Quote>): boolean {
  return (
    a.price === b.price &&
    a.bid === b.bid &&
    a.ask === b.ask &&
    a.volume === b.volume &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.avgVolume30d === b.avgVolume30d &&
    a.low52w === b.low52w &&
    a.high52w === b.high52w
  );
}

function sameCandle(a: Candle, b: Candle): boolean {
  return a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume;
}

export function subscribeExchange(key: string, interval: Interval | null, listener: (message: Message) => void) {
  const market = parseMarketKey(key);
  if (!market) throw new Error('Invalid stream market.');
  const channel = interval ? 'candle' : 'ticker', sessionKey = key + '|' + (interval ?? 'ticker');
  let session = sessions.get(sessionKey);
  if (!session) {
    if (sessions.size >= 128) throw new Error('Too many active market streams.');
    session = { listeners: new Set(), stopped: false };
    sessions.set(sessionKey, session);
    const current = session;
    const publish = (message: Message) => {
      if (current.stopped) return;
      if (message.update && current.last?.update && message.update.kind === current.last.update.kind) {
        const duplicate = message.update.kind === 'quote' && current.last.update.kind === 'quote'
          ? sameQuote(message.update.quote, current.last.update.quote)
          : message.update.kind === 'candle' && current.last.update.kind === 'candle'
            ? sameCandle(message.update.candle, current.last.update.candle)
            : false;
        if (duplicate && message.update.receivedAt - current.last.update.receivedAt < 1000) return;
      }
      current.last = message;
      for (const subscriber of current.listeners) subscriber(message);
    };

    if (market.provider === 'oanda') {
      current.release = subscribeOandaStream(key, interval, publish);
    } else if (market.provider === 'backtest') {
      publish({ channel, polling: true });
    } else {
      void (async () => {
        while (!current.stopped) {
          try {
            const handle = await resolveExchangeMarket(key, true);
            current.release = handle.release;
            if (current.stopped) { handle.release(); return; }
            const expire = () => {
              if (!marketExpired(handle.reference)) {
                current.expiryTimer = setTimeout(expire, Math.min(2147483647, Math.max(1, handle.reference.expiry! - Date.now())));
                current.expiryTimer.unref?.();
                return;
              }
              publish({ channel, expired: true });
              current.stopped = true;
              void current.unwatch?.().catch(() => {});
              current.release?.();
              current.release = undefined;
            };
            if (marketExpired(handle.reference)) { expire(); return; }
            clearTimeout(current.expiryTimer);
            if (handle.reference.type === 'option' && handle.reference.expiry) {
              current.expiryTimer = setTimeout(expire, Math.min(2147483647, Math.max(1, handle.reference.expiry - Date.now())));
              current.expiryTimer.unref?.();
            }
            const method = interval ? 'watchOHLCV' : 'watchTicker';
            if (!handle.exchange.has[method] || (interval && sourceInterval(handle.exchange.timeframes, interval) !== interval)) {
              publish({ channel, polling: true });
              return;
            }
            const unwatch = interval ? 'unWatchOHLCV' : 'unWatchTicker';
            if (handle.exchange.has[unwatch]) {
              current.unwatch = () => interval
                ? handle.exchange.unWatchOHLCV(market.exchangeSymbol, timeframeCode(interval))
                : handle.exchange.unWatchTicker(market.exchangeSymbol);
            }
            while (!current.stopped) {
              try {
                const now = Date.now();
                if (interval) {
                  const rows = await handle.exchange.watchOHLCV(market.exchangeSymbol, timeframeCode(interval));
                  if (current.stopped || marketExpired(handle.reference)) return;
                  const candle = decodeExchangeCandles(rows, market.type === 'option').at(-1)!;
                  if (intervalStart(candle.time, interval) !== candle.time || candle.time > Date.now() / 1000 + 60) {
                    throw new Error('Invalid streamed candle timestamp.');
                  }
                  publish({ channel, update: { kind: 'candle', symbol: key, candle, eventTime: Date.now(), receivedAt: Date.now() } });
                } else {
                  const ticker = await handle.exchange.watchTicker(market.exchangeSymbol);
                  if (current.stopped || marketExpired(handle.reference)) return;
                  publish({ channel, update: { kind: 'quote', symbol: key, quote: decodeExchangeQuote(key, ticker), eventTime: Date.now(), receivedAt: Date.now() } });
                }
                if (Date.now() - now < 25) await new Promise(resolve => setTimeout(resolve, 25));
              } catch (error) {
                if (!current.stopped) {
                  publish({ channel, error: error instanceof Error ? error.message : 'Exchange stream failed.' });
                  await new Promise(resolve => setTimeout(resolve, 2000));
                }
              }
            }
          } catch (error) {
            publish({ channel, error: error instanceof Error ? error.message : 'Exchange connection failed.' });
          } finally {
            current.release?.();
            current.release = undefined;
            current.unwatch = undefined;
          }
          if (!current.stopped) await new Promise(resolve => setTimeout(resolve, 2000));
        }
      })();
    }
  }
  if (session.closeTimer) {
    clearTimeout(session.closeTimer);
    session.closeTimer = undefined;
  }
  session.listeners.add(listener);
  if (session.last) listener(session.last);
  const current = session;
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size && !current.closeTimer) {
      current.closeTimer = setTimeout(() => {
        if (current.listeners.size) return;
        current.stopped = true;
        clearTimeout(current.expiryTimer);
        if (sessions.get(sessionKey) === current) sessions.delete(sessionKey);
        void current.unwatch?.().catch(() => {});
        current.release?.();
        current.release = undefined;
      }, 500);
      current.closeTimer.unref?.();
    }
  };
}
