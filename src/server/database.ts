import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AlertEvent, AlertRule, Workspace } from '../lib/types';
import { requireLocalStorage } from './community-storage';
import { DEFAULT_WORKSPACE } from '../lib/instruments';

export function openDatabase(path = process.env.FIRSTCHARTVIEW_DB ?? 'data/firstchartview.sqlite') {
  requireLocalStorage();
  if (path !== ':memory:') mkdirSync(dirname(resolve(/* turbopackIgnore: true */ path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS alerts (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, metric TEXT NOT NULL DEFAULT 'price', condition TEXT NOT NULL, target REAL NOT NULL, mode TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, triggered_at INTEGER, last_price REAL);
    CREATE TABLE IF NOT EXISTS alert_events (id TEXT PRIMARY KEY, alert_id TEXT NOT NULL UNIQUE, symbol TEXT NOT NULL, metric TEXT NOT NULL DEFAULT 'price', price REAL NOT NULL, target REAL NOT NULL, condition TEXT NOT NULL, mode TEXT NOT NULL, created_at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS worker_status (id INTEGER PRIMARY KEY CHECK(id=1), heartbeat INTEGER NOT NULL, error TEXT);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, csrf_token TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS workspaces (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chart_layouts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL COLLATE NOCASE, payload TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(user_id,name));
    CREATE TABLE IF NOT EXISTS auth_limits (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, reset_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS exchange_credentials (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, label TEXT NOT NULL, encrypted_payload TEXT NOT NULL, sandbox INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(user_id,provider,label));
    CREATE TABLE IF NOT EXISTS legacy_import (id INTEGER PRIMARY KEY CHECK(id=1), user_id TEXT NOT NULL REFERENCES users(id), imported_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS exchange_credentials_owner ON exchange_credentials(user_id);
  `);
  // Additive migration: preserve original single-user tables, quarantine unowned
  // rows, and never silently grant them to the first registrant.
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const table of ['alerts', 'alert_events']) {
      if (!db.prepare(`PRAGMA table_info(${table})`).all().some(column => column.name === 'user_id')) db.exec(`ALTER TABLE ${table} ADD COLUMN user_id TEXT REFERENCES users(id)`);
      if (!db.prepare(`PRAGMA table_info(${table})`).all().some(column => column.name === 'metric')) db.exec(`ALTER TABLE ${table} ADD COLUMN metric TEXT NOT NULL DEFAULT 'price'`);
      db.exec(`CREATE INDEX IF NOT EXISTS ${table}_owner ON ${table}(user_id)`);
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); db.close(); throw error; }
  return db;
}
type DB = ReturnType<typeof openDatabase>;
let instance: DB | undefined;
export function database() { return instance ??= openDatabase(); }
export function getWorkspace(userId: string, db = database()): { workspace: Workspace | null; updatedAt: number | null } {
  const row = db.prepare('SELECT payload, updated_at FROM workspaces WHERE user_id=?').get(userId) as { payload: string; updated_at: number } | undefined;
  return { workspace: row ? JSON.parse(row.payload) : null, updatedAt: row?.updated_at ?? null };
}
export function saveWorkspace(userId: string, workspace: Workspace, db = database()) {
  const now = Date.now();
  db.prepare('INSERT INTO workspaces VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').run(userId, JSON.stringify(workspace), now);
  return now;
}
function alertRow(row: Record<string, unknown>): AlertRule {
  return { id: String(row.id), symbol: String(row.symbol), metric: (row.metric ?? 'price') as AlertRule['metric'], condition: row.condition as AlertRule['condition'], target: Number(row.target), mode: row.mode as AlertRule['mode'], active: Boolean(row.active), createdAt: Number(row.created_at), triggeredAt: row.triggered_at === null ? null : Number(row.triggered_at), lastPrice: row.last_price === null ? null : Number(row.last_price) };
}
export function listAlerts(userId: string, db = database()) { return db.prepare('SELECT * FROM alerts WHERE user_id=? ORDER BY created_at DESC').all(userId).map(alertRow); }
export function activeAlerts(db = database()) {
  return db.prepare('SELECT * FROM alerts WHERE active=1 AND user_id IS NOT NULL').all().map(row => ({ ...alertRow(row), userId: String(row.user_id) }));
}
export function createAlert(userId: string, value: Pick<AlertRule, 'symbol' | 'condition' | 'target' | 'mode'> & { metric?: AlertRule['metric'] }, db = database()) {
  if (Number((db.prepare('SELECT COUNT(*) AS count FROM alerts WHERE user_id=?').get(userId)!).count) >= 100) throw new Error('Maximum 100 alerts; delete old alerts first');
  const id = randomUUID();
  db.prepare('INSERT INTO alerts (id,symbol,metric,condition,target,mode,created_at,user_id) VALUES (?,?,?,?,?,?,?,?)').run(id, value.symbol, value.metric ?? 'price', value.condition, value.target, value.mode, Date.now(), userId);
  return listAlerts(userId, db).find(a => a.id === id)!;
}
export function deleteAlert(userId: string, id: string, db = database()) { return db.prepare('DELETE FROM alerts WHERE id=? AND user_id=?').run(id, userId).changes > 0; }
export function listEvents(userId: string, db = database()): AlertEvent[] {
  return db.prepare('SELECT * FROM alert_events WHERE user_id=? ORDER BY created_at DESC LIMIT 200').all(userId).map(r => ({ id: String(r.id), alertId: String(r.alert_id), symbol: String(r.symbol), metric: (r.metric ?? 'price') as AlertEvent['metric'], price: Number(r.price), target: Number(r.target), condition: r.condition as AlertEvent['condition'], mode: r.mode as AlertEvent['mode'], createdAt: Number(r.created_at), read: Boolean(r.read) }));
}
export function markEventsRead(userId: string, db = database()) { db.prepare('UPDATE alert_events SET read=1 WHERE read=0 AND user_id=?').run(userId); }
export function heartbeat(error: string | null, db = database()) { db.prepare('INSERT INTO worker_status VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat,error=excluded.error').run(Date.now(), error); }
export function workerStatus(db = database()) {
  const row = db.prepare('SELECT heartbeat,error FROM worker_status WHERE id=1').get();
  return { heartbeat: row ? Number(row.heartbeat) : null, error: row?.error ? String(row.error) : null };
}

export function importLegacyWorkspace(userId: string, db = database()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('SELECT id FROM users WHERE id=?').get(userId)) throw new Error('Account does not exist');
    if (db.prepare('SELECT id FROM legacy_import WHERE id=1').get()) throw new Error('Legacy data has already been imported');
    const legacy = db.prepare('SELECT payload,updated_at FROM workspace WHERE id=1').get();
    const existing = getWorkspace(userId, db).workspace;
    if (legacy && existing && JSON.stringify(existing) !== JSON.stringify(DEFAULT_WORKSPACE)) throw new Error('Destination has a customized workspace; refusing to overwrite it');
    if (legacy) db.prepare('INSERT INTO workspaces VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').run(userId, String(legacy.payload), Number(legacy.updated_at));
    const alerts = db.prepare('UPDATE alerts SET user_id=? WHERE user_id IS NULL').run(userId).changes;
    const events = db.prepare('UPDATE alert_events SET user_id=? WHERE user_id IS NULL').run(userId).changes;
    db.prepare('INSERT INTO legacy_import VALUES (1,?,?)').run(userId, Date.now());
    db.exec('COMMIT');
    return { workspaceCopied: Boolean(legacy), alerts, events };
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
