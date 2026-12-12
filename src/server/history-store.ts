import { DatabaseSync } from 'node:sqlite';
import { intervalMinutes, intervalStart, intervalEnd, isCalendarInterval } from '../lib/timeframes';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { instrument } from '../lib/instruments';
import { parseMarketKey } from '../lib/markets';
import type { Candle, Interval, MarketObservation, PublicTrade } from '../lib/types';
import type { HistoryInfo } from '../lib/history';
import { requireLocalStorage } from './community-storage';
export function historyMarketKey(symbol: string) {
  const item = instrument(symbol);
  if (item.market) return item.market.key;
  if (item.deltaSymbol) return 'delta-india:' + item.short + '/USD:USD';
  if (item.pair) return 'kraken:' + item.short + '/USD';
  throw new Error('Historical exchange data is available for live crypto markets.');
}
export function openHistoryDatabase(path = process.env.FIRSTCHARTVIEW_HISTORY_DB ?? 'data/market-history.sqlite') {
  requireLocalStorage();
  if (path !== ':memory:') mkdirSync(dirname(resolve(/* turbopackIgnore: true */ path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS candles (symbol TEXT NOT NULL, interval TEXT NOT NULL, time INTEGER NOT NULL, open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY(symbol,interval,time)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS market_observations (symbol TEXT NOT NULL, time INTEGER NOT NULL, funding_rate REAL, open_interest REAL, open_interest_value REAL, mark_price REAL, index_price REAL, long_short_ratio REAL, fetched_at INTEGER NOT NULL, PRIMARY KEY(symbol,time)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS market_trades (symbol TEXT NOT NULL, trade_id TEXT NOT NULL, time INTEGER NOT NULL, price REAL NOT NULL, amount REAL NOT NULL, side TEXT, fetched_at INTEGER NOT NULL, PRIMARY KEY(symbol,trade_id)) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS market_observations_time ON market_observations(symbol,time); CREATE INDEX IF NOT EXISTS market_trades_time ON market_trades(symbol,time); CREATE TABLE IF NOT EXISTS history_windows (symbol TEXT NOT NULL, interval TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, checked_at INTEGER NOT NULL, limit_reason TEXT, PRIMARY KEY(symbol,interval,start,end)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS archive_targets (symbol TEXT NOT NULL, interval TEXT NOT NULL, enabled INTEGER NOT NULL, worker_updated INTEGER, worker_error TEXT, PRIMARY KEY(symbol,interval)) WITHOUT ROWID;');
  return db;
}
type DB = ReturnType<typeof openHistoryDatabase>;
let db: DB | undefined;
export function historyDatabase() { return db ??= openHistoryDatabase(); }
export function archiveCandles(symbol: string, interval: Interval, candles: Candle[], database = historyDatabase()) {
  const key = historyMarketKey(symbol), step = intervalMinutes(interval) * 60;
  const statement = database.prepare('INSERT INTO candles VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,interval,time) DO UPDATE SET open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume,fetched_at=excluded.fetched_at');
  database.exec('BEGIN IMMEDIATE');
  try {
    const now = Date.now();
    for (const c of candles) if (Object.values(c).every(Number.isFinite) && c.time > 0 && intervalStart(c.time, interval) === c.time && c.time <= now / 1000 + step && c.low > 0 && c.volume >= 0 && c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close)) statement.run(key, interval, c.time, c.open, c.high, c.low, c.close, c.volume, now);
    database.exec('COMMIT');
  } catch (error) { database.exec('ROLLBACK'); throw error; }
}
export function archiveMarketObservation(symbol: string, value: MarketObservation, database = historyDatabase()) {
  const key = historyMarketKey(symbol), time = Math.floor(value.time / 1000) * 1000, now = Date.now();
  if (!Number.isFinite(time) || time <= 0) return;
  database.prepare('INSERT INTO market_observations VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,time) DO UPDATE SET funding_rate=COALESCE(excluded.funding_rate,funding_rate),open_interest=COALESCE(excluded.open_interest,open_interest),open_interest_value=COALESCE(excluded.open_interest_value,open_interest_value),mark_price=COALESCE(excluded.mark_price,mark_price),index_price=COALESCE(excluded.index_price,index_price),long_short_ratio=COALESCE(excluded.long_short_ratio,long_short_ratio),fetched_at=excluded.fetched_at').run(key, time, value.fundingRate ?? null, value.openInterest ?? null, value.openInterestValue ?? null, value.markPrice ?? null, value.indexPrice ?? null, value.longShortRatio ?? null, now);
}
export function archiveMarketTrades(symbol: string, trades: PublicTrade[], database = historyDatabase()) {
  const key = historyMarketKey(symbol), statement = database.prepare('INSERT INTO market_trades VALUES (?,?,?,?,?,?,?) ON CONFLICT(symbol,trade_id) DO UPDATE SET time=excluded.time,price=excluded.price,amount=excluded.amount,side=excluded.side,fetched_at=excluded.fetched_at');
  database.exec('BEGIN IMMEDIATE'); try { const now = Date.now(); for (const trade of trades) if (Number.isFinite(trade.time) && Number.isFinite(trade.price) && Number.isFinite(trade.amount) && trade.time > 0 && trade.price > 0 && trade.amount > 0) statement.run(key, trade.id, trade.time, trade.price, trade.amount, trade.side ?? null, now); database.exec('COMMIT'); } catch (error) { database.exec('ROLLBACK'); throw error; }
}
export function readMarketObservations(symbol: string, before = Number.MAX_SAFE_INTEGER, limit = 5000, database = historyDatabase()): MarketObservation[] {
  return database.prepare('SELECT time,funding_rate,open_interest,open_interest_value,mark_price,index_price,long_short_ratio FROM market_observations WHERE symbol=? AND time<? ORDER BY time DESC LIMIT ?').all(historyMarketKey(symbol), before, Math.min(10000, Math.max(1, limit))).reverse().map(row => ({ time: Number(row.time), ...(row.funding_rate !== null ? { fundingRate: Number(row.funding_rate) } : {}), ...(row.open_interest !== null ? { openInterest: Number(row.open_interest) } : {}), ...(row.open_interest_value !== null ? { openInterestValue: Number(row.open_interest_value) } : {}), ...(row.mark_price !== null ? { markPrice: Number(row.mark_price) } : {}), ...(row.index_price !== null ? { indexPrice: Number(row.index_price) } : {}), ...(row.long_short_ratio !== null ? { longShortRatio: Number(row.long_short_ratio) } : {}) }));
}
export function readMarketTrades(symbol: string, before = Number.MAX_SAFE_INTEGER, limit = 5000, database = historyDatabase()): PublicTrade[] {
  return database.prepare('SELECT trade_id,time,price,amount,side FROM market_trades WHERE symbol=? AND time<? ORDER BY time DESC LIMIT ?').all(historyMarketKey(symbol), before, Math.min(10000, Math.max(1, limit))).reverse().map(row => ({ id: String(row.trade_id), time: Number(row.time), price: Number(row.price), amount: Number(row.amount), ...(row.side === 'buy' || row.side === 'sell' ? { side: row.side } : {}) }));
}
export function readArchivedCandles(symbol: string, interval: Interval, options: { start?: number; before?: number; limit?: number } = {}, database = historyDatabase()): Candle[] {
  const rows = database.prepare('SELECT time,open,high,low,close,volume FROM candles WHERE symbol=? AND interval=? AND time>=? AND time<? ORDER BY time DESC LIMIT ?').all(historyMarketKey(symbol), interval, options.start ?? 0, options.before ?? Number.MAX_SAFE_INTEGER, Math.min(10000, Math.max(1, options.limit ?? 5000)));
  return rows.reverse().map(row => ({ time: Number(row.time), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume) }));
}
export function historyInfo(symbol: string, interval: Interval, database = historyDatabase()): HistoryInfo {
  const key = historyMarketKey(symbol);
  const row = database.prepare('SELECT COUNT(*) AS count,MIN(time) AS earliest,MAX(time) AS latest FROM candles WHERE symbol=? AND interval=?').get(key, interval)!;
  const times = isCalendarInterval(interval) ? database.prepare('SELECT time FROM candles WHERE symbol=? AND interval=? ORDER BY time').all(key, interval).map(row => Number(row.time)) : [];
  const gaps = isCalendarInterval(interval) ? { count: times.filter((time, index) => index > 0 && time > intervalEnd(times[index - 1], interval)).length } : database.prepare('SELECT COUNT(*) AS count FROM (SELECT time-LAG(time) OVER (ORDER BY time) AS gap FROM candles WHERE symbol=? AND interval=?) WHERE gap>?').get(key, interval, intervalMinutes(interval) * 60)!;
  const target = database.prepare('SELECT * FROM archive_targets WHERE symbol=? AND interval=?').get(key, interval);
  return { count: Number(row.count), earliest: row.earliest === null ? null : Number(row.earliest), latest: row.latest === null ? null : Number(row.latest), gaps: Number(gaps.count), tracking: Boolean(target?.enabled), workerUpdated: target?.worker_updated ? Number(target.worker_updated) : null, workerError: target?.worker_error ? String(target.worker_error) : null };
}
export function setHistoryTracking(symbol: string, interval: Interval, enabled: boolean, database = historyDatabase()) {
  const key = historyMarketKey(symbol);
  const existing = database.prepare('SELECT enabled FROM archive_targets WHERE symbol=? AND interval=?').get(key, interval);
  if (enabled && !existing?.enabled && Number(database.prepare('SELECT COUNT(*) AS count FROM archive_targets WHERE enabled=1').get()!.count) >= 12) throw new Error('Up to 12 market/timeframe archives can collect continuously. Stop another archive first.');
  database.prepare('INSERT INTO archive_targets(symbol,interval,enabled) VALUES (?,?,?) ON CONFLICT(symbol,interval) DO UPDATE SET enabled=excluded.enabled').run(key, interval, Number(enabled));
  return historyInfo(symbol, interval, database);
}
export function activeHistoryTargets(database = historyDatabase()) { return database.prepare('SELECT symbol,interval FROM archive_targets WHERE enabled=1').all().map(row => ({ symbol: String(row.symbol), interval: String(row.interval) as Interval })); }
export function historyWorkerHeartbeat(symbol: string, interval: Interval, error: string | null, database = historyDatabase()) { database.prepare('UPDATE archive_targets SET worker_updated=?,worker_error=? WHERE symbol=? AND interval=?').run(Date.now(), error, historyMarketKey(symbol), interval); }
export function checkedHistoryWindow(symbol: string, interval: Interval, start: number, end: number, database = historyDatabase()) { return database.prepare('SELECT limit_reason FROM history_windows WHERE symbol=? AND interval=? AND start=? AND end=?').get(historyMarketKey(symbol), interval, start, end); }
export function markHistoryWindow(symbol: string, interval: Interval, start: number, end: number, reason?: string, database = historyDatabase()) { database.prepare('INSERT INTO history_windows VALUES (?,?,?,?,?,?) ON CONFLICT(symbol,interval,start,end) DO UPDATE SET checked_at=excluded.checked_at,limit_reason=excluded.limit_reason').run(historyMarketKey(symbol), interval, start, end, Date.now(), reason ?? null); }
