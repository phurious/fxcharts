import { randomUUID } from 'node:crypto';
import type { ChartLayout, LayoutWorkspaceSnapshot, SavedChartLayout, Workspace } from '../lib/types';
import { database, saveWorkspace } from './database';
import { withLayout } from '../lib/layouts';
import { extractLayoutSnapshot, parseLayoutSnapshot } from '../lib/layout-storage';
import { HttpError } from './http';

type DB = ReturnType<typeof database>;

export const LOCAL_LAYOUT_USER_ID = '__fxcharts_local__';

export function ensureLocalLayoutUser(db = database()): string {
  db.prepare('INSERT OR IGNORE INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
    LOCAL_LAYOUT_USER_ID,
    LOCAL_LAYOUT_USER_ID,
    'Local Workspace',
    'disabled',
    0,
  );
  return LOCAL_LAYOUT_USER_ID;
}

function decode(row: Record<string, unknown>): SavedChartLayout {
  const raw = JSON.parse(String(row.payload)) as Record<string, unknown>;
  const wrapped = raw && typeof raw === 'object' && 'config' in raw && raw.config && typeof raw.config === 'object';
  const config = (wrapped ? raw.config : raw) as ChartLayout;
  const snapshot = wrapped && raw.snapshot ? parseLayoutSnapshot(raw.snapshot) : undefined;
  return {
    id: String(row.id),
    name: String(row.name),
    config,
    ...(snapshot ? { snapshot } : {}),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function encodePayload(config: ChartLayout, workspace?: Workspace, snapshot?: LayoutWorkspaceSnapshot): string {
  const resolved = snapshot ?? (workspace ? extractLayoutSnapshot(workspace) : undefined);
  return JSON.stringify(resolved ? { config, snapshot: resolved } : config);
}

export function listLayouts(userId: string, db = database()) {
  return db.prepare('SELECT * FROM chart_layouts WHERE user_id=? ORDER BY updated_at DESC,id').all(userId).map(decode);
}

export function getLayout(userId: string, id: string, db = database()) {
  const row = db.prepare('SELECT * FROM chart_layouts WHERE user_id=? AND id=?').get(userId, id);
  return row ? decode(row) : null;
}

function ensureUniqueName(userId: string, name: string, id: string | null, db: DB) {
  const duplicate = db.prepare('SELECT id FROM chart_layouts WHERE user_id=? AND name=?').get(userId, name);
  if (duplicate && duplicate.id !== id) throw new HttpError('A layout with this name already exists', 409);
}

export function createLayout(userId: string, value: { name: string; config: ChartLayout; workspace?: Workspace; snapshot?: LayoutWorkspaceSnapshot }, db = database()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (Number(db.prepare('SELECT COUNT(*) AS count FROM chart_layouts WHERE user_id=?').get(userId)!.count) >= 20) throw new HttpError('Maximum 20 saved layouts per account', 409);
    ensureUniqueName(userId, value.name, null, db);
    const id = randomUUID(), now = Date.now();
    db.prepare('INSERT INTO chart_layouts VALUES (?,?,?,?,?,?)').run(id, userId, value.name, encodePayload(value.config, value.workspace, value.snapshot), now, now);
    if (value.workspace) saveWorkspace(userId, { ...withLayout(value.workspace, value.config), selectedLayoutId: id }, db);
    const record = getLayout(userId, id, db)!;
    db.exec('COMMIT'); return record;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function updateLayout(userId: string, id: string, value: { name: string; config: ChartLayout; workspace?: Workspace; snapshot?: LayoutWorkspaceSnapshot }, db = database()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const prev = getLayout(userId, id, db);
    if (!prev) throw new HttpError('Layout not found', 404);
    ensureUniqueName(userId, value.name, id, db);
    db.prepare('UPDATE chart_layouts SET name=?,payload=?,updated_at=? WHERE user_id=? AND id=?').run(
      value.name,
      encodePayload(value.config, value.workspace, value.snapshot ?? prev.snapshot),
      Date.now(),
      userId,
      id,
    );
    if (value.workspace) saveWorkspace(userId, { ...withLayout(value.workspace, value.config), selectedLayoutId: id }, db);
    const record = getLayout(userId, id, db)!;
    db.exec('COMMIT'); return record;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function deleteLayout(userId: string, id: string, db = database()) {
  return db.prepare('DELETE FROM chart_layouts WHERE user_id=? AND id=?').run(userId, id).changes > 0;
}
