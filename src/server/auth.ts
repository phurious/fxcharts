import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { database } from './database';
import { HttpError, requestOrigin, requireSameOrigin } from './http';
import type { User } from '../lib/types';

export const SESSION_COOKIE = 'firstchartview_session';
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DUMMY_HASH = `scrypt$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(32).toString('base64url')}`;
type DB = ReturnType<typeof database>;
export type Session = { user: User; csrfToken: string; expiresAt: number };
export function digest(value: string) { return createHash('sha256').update(value).digest('hex'); }
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, 32, SCRYPT, (error, key) => error ? reject(error) : resolve(key)));
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64url')}$${(await derive(password, salt)).toString('base64url')}`;
}
export async function verifyPassword(password: string, encoded: string) {
  const [algorithm, salt, value] = encoded.split('$');
  if (algorithm !== 'scrypt' || !salt || !value) return false;
  const expected = Buffer.from(value, 'base64url');
  const saltBytes = Buffer.from(salt, 'base64url');
  if (expected.length !== 32 || saltBytes.length !== 16) return false;
  const computed = await derive(password, saltBytes);
  return timingSafeEqual(expected, computed);
}
export function parseCredentials(input: unknown, registering: boolean) {
  if (!input || typeof input !== 'object') throw new HttpError('Enter your account details', 400);
  const value = input as Record<string, unknown>;
  const username = typeof value.username === 'string' ? value.username.trim().toLowerCase() : '';
  const password = typeof value.password === 'string' ? value.password : '';
  if (!/^[a-z0-9_]{3,32}$/.test(username)) throw new HttpError('Username must be 3–32 letters, numbers or underscores', 400);
  if (password.length < (registering ? 12 : 1) || password.length > 128 || Buffer.byteLength(password) > 512) throw new HttpError(registering ? 'Password must be 12–128 characters' : 'Invalid username or password', registering ? 400 : 401);
  const displayName = typeof value.displayName === 'string' ? value.displayName.trim() : username;
  if (registering && (!displayName || displayName.length > 60)) throw new HttpError('Display name must be 1–60 characters', 400);
  return { username, password, displayName };
}
export function consumeLimit(key: string, limit: number, windowMs: number, db = database(), now = Date.now()) {
  db.prepare('DELETE FROM auth_limits WHERE reset_at<=?').run(now);
  const row = db.prepare(`INSERT INTO auth_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET
    attempts=CASE WHEN auth_limits.reset_at<=? THEN 1 ELSE auth_limits.attempts+1 END,
    reset_at=CASE WHEN auth_limits.reset_at<=? THEN excluded.reset_at ELSE auth_limits.reset_at END
    RETURNING attempts`).get(key, now + windowMs, now, now)!;
  if (Number(row.attempts) > limit) throw new HttpError('Too many attempts. Please try again later.', 429);
}
export async function registerAccount(input: unknown, db = database()): Promise<User> {
  const { username, password, displayName } = parseCredentials(input, true);
  if (db.prepare('SELECT id FROM users WHERE username=?').get(username)) throw new HttpError('Username is already taken', 409);
  const passwordHash = await hashPassword(password);
  const user = { id: randomUUID(), username, displayName };
  try { db.prepare('INSERT INTO users VALUES (?,?,?,?,?)').run(user.id, username, displayName, passwordHash, Date.now()); }
  catch (error) {
    if (db.prepare('SELECT id FROM users WHERE username=?').get(username)) throw new HttpError('Username is already taken', 409);
    throw error;
  }
  return user;
}
export async function loginAccount(input: unknown, db = database()): Promise<User> {
  const { username, password } = parseCredentials(input, false);
  const key = `login:${digest(username)}`;
  consumeLimit(key, 8, 15 * 60000, db);
  const row = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  const valid = await verifyPassword(password, row ? String(row.password_hash) : DUMMY_HASH);
  if (!row || !valid) throw new HttpError('Invalid username or password', 401);
  db.prepare('DELETE FROM auth_limits WHERE key=?').run(key);
  return { id: String(row.id), username: String(row.username), displayName: String(row.display_name) };
}
export function createSession(user: User, db = database(), now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_SECONDS * 1000;
  db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
  db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?)').run(digest(token), user.id, csrfToken, expiresAt, now);
  return { token, user, csrfToken, expiresAt };
}
export function sessionToken(request: Request): string | null {
  const cookies = request.headers.get('cookie')?.split(';') ?? [];
  const raw = cookies.map(cookie => cookie.trim()).find(cookie => cookie.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  return raw && /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : null;
}
export function getSession(request: Request, db = database(), now = Date.now()): Session | null {
  requestOrigin(request);
  const token = sessionToken(request);
  if (!token) return null;
  const row = db.prepare(`SELECT users.id,users.username,users.display_name,sessions.csrf_token,sessions.expires_at
    FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?`).get(digest(token), now);
  return row ? { user: { id: String(row.id), username: String(row.username), displayName: String(row.display_name) }, csrfToken: String(row.csrf_token), expiresAt: Number(row.expires_at) } : null;
}
export function requireSession(request: Request, write = false, db = database()): Session {
  const session = getSession(request, db);
  if (!session) throw new HttpError('Sign in to access your workspace', 401);
  const expectedAccount = request.headers.get('x-account-id');
  if (expectedAccount && expectedAccount !== session.user.id) throw new HttpError('Account changed. Refresh your session.', 401);
  if (write) {
    requireSameOrigin(request);
    const token = request.headers.get('x-csrf-token') ?? '';
    const a = Buffer.from(token), b = Buffer.from(session.csrfToken);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError('Invalid CSRF token. Refresh and try again.', 403);
  }
  return session;
}
export function revokeSession(request: Request, db = database()) {
  const token = sessionToken(request);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token));
}
export function sessionCookie(request: Request, token: string, expires = false) {
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${expires ? 0 : SESSION_SECONDS}${requestOrigin(request).startsWith('https:') ? '; Secure' : ''}`;
}
