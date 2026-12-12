import { randomUUID } from 'node:crypto';
import type { AlertCondition, AlertMetric, FeedMode, Quote } from '../lib/types';
import { database, activeAlerts } from './database';

export function matchesAlert(condition: AlertCondition, target: number, price: number, previous: number | null) {
  if (!Number.isFinite(price) || price <= 0) return false;
  switch (condition) {
    case 'above': return price > target;
    case 'below': return price < target;
    case 'cross_up': return previous !== null && previous <= target && price > target;
    case 'cross_down': return previous !== null && previous >= target && price < target;
  }
}
export type AlertValues = Partial<Record<AlertMetric, number>>;
export function evaluateAlerts(mode: FeedMode, quotes: Quote[], valuesOrDb: Map<string, AlertValues> | ReturnType<typeof database> = new Map(), dbOrNow: ReturnType<typeof database> | number = database(), suppliedNow = Date.now()) {
  // Keep the original evaluateAlerts(mode, quotes, db, now) contract for integrations and tests.
  const values = valuesOrDb instanceof Map ? valuesOrDb : new Map<string, AlertValues>();
  const db = valuesOrDb instanceof Map ? (typeof dbOrNow === 'number' ? database() : dbOrNow) : valuesOrDb;
  const now = valuesOrDb instanceof Map ? suppliedNow : (typeof dbOrNow === 'number' ? dbOrNow : suppliedNow);
  const prices = new Map(quotes.map(q => [q.symbol, q.price]));
  let triggered = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const alert of activeAlerts(db).filter(a => a.mode === mode)) {
      const price = alert.metric === 'price' ? prices.get(alert.symbol) : values.get(alert.symbol)?.[alert.metric];
      if (price === undefined || !Number.isFinite(price) || price <= 0) continue;
      if (matchesAlert(alert.condition, alert.target, price, alert.lastPrice)) {
        db.prepare('INSERT OR IGNORE INTO alert_events (id,alert_id,symbol,metric,price,target,condition,mode,created_at,user_id) VALUES (?,?,?,?,?,?,?,?,?,?)').run(randomUUID(), alert.id, alert.symbol, alert.metric, price, alert.target, alert.condition, mode, now, alert.userId);
        db.prepare('UPDATE alerts SET active=0,triggered_at=?,last_price=? WHERE id=?').run(now, price, alert.id);
        triggered++;
      } else db.prepare('UPDATE alerts SET last_price=? WHERE id=?').run(price, alert.id);
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return triggered;
}
