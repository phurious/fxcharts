import { createHash, randomUUID } from 'node:crypto';
import { assertSupportedCustomScript } from '../lib/customScript';
import { instrument } from '../lib/instruments';
import { isInterval } from '../lib/timeframes';
import { PUBLIC_EDIT_WINDOW, canUsePublication, publicationId, publicationTags, publicationText, type NewPublication, type PublicationAuthor, type PublicationChart, type PublicationDetail, type PublicationRecord, type PublicationSummary } from '../lib/publications';
import { publicationStore, type PublicationFilter, type PublicationStore } from './publication-store';
import { database } from './database';
import { supabaseAdmin, supabaseAuthEnabled, databaseError } from './supabase';
import { HttpError } from './http';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const isPublicationModerator = (id?: string) => !!id && (process.env.FIRSTCHARTVIEW_MODERATOR_IDS ?? '').split(',').map(v => v.trim()).includes(id);
export function parsePublicationChart(value: unknown): PublicationChart {
  const v = value as Partial<PublicationChart> | null;
  if (!v || typeof v.symbol !== 'string' || !isInterval(v.interval)) throw new HttpError('Choose a supported chart symbol and timeframe.', 400);
  instrument(v.symbol);
  const image = v.image;
  if (typeof image !== 'string' || image.length > 1200000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(image)) throw new HttpError('Include a PNG chart snapshot smaller than 900 KB.', 400);
  const bytes = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || bytes.readUInt32BE(16) < 1 || bytes.readUInt32BE(20) < 1 || bytes.readUInt32BE(16) > 4096 || bytes.readUInt32BE(20) > 4096) throw new HttpError('Invalid chart PNG.', 400);
  return { symbol: v.symbol, interval: v.interval, image };
}
export function parseNewPublication(input: unknown): NewPublication {
  if (!input || typeof input !== 'object') throw new HttpError('Enter publication details.', 400);
  const v = input as NewPublication;
  try {
    assertSupportedCustomScript(v.source);
    if (!['public', 'private'].includes(v.privacy) || !['open', 'protected', 'invite-only'].includes(v.access)) throw new Error('Choose privacy and source visibility.');
    if (!publicationId(v.requestId) || typeof v.scriptId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(v.scriptId)) throw new Error('Invalid publication request.');
    if (v.privacy === 'public' && v.acknowledged !== true) throw new Error('Confirm the publishing rules before publishing publicly.');
    return { scriptId: v.scriptId, source: v.source, requestId: v.requestId, title: publicationText(v.title, 'Title', 3, 100), description: publicationText(v.description, 'Description', 20, 10000), privacy: v.privacy, access: v.access, categories: publicationTags(v.categories, true), tags: publicationTags(v.tags), instructions: publicationText(v.instructions ?? '', 'Author instructions', v.access === 'invite-only' ? 10 : 0, 3000), license: v.access === 'open' ? publicationText(v.license ?? 'MPL-2.0', 'License', 1, 100) : 'All rights reserved', chart: parsePublicationChart(v.chart), acknowledged: v.acknowledged === true };
  } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(error instanceof Error ? error.message : 'Invalid publication.', 400); }
}
export async function resolvePublicationUser(username: string): Promise<PublicationAuthor | null> {
  if (!/^[a-z0-9_]{3,32}$/.test(username)) return null;
  if (!supabaseAuthEnabled()) { const row = database().prepare('SELECT id,username,display_name FROM users WHERE username=?').get(username); return row ? { id: String(row.id), username: String(row.username), displayName: String(row.display_name) } : null; }
  const { data, error } = await supabaseAdmin().from('profiles').select('id,username,display_name').eq('username', username).maybeSingle(); databaseError(error);
  return data ? { id: data.id, username: data.username, displayName: data.display_name } : null;
}
export function publicationSummary(r: PublicationRecord, viewer?: string, now = Date.now()): PublicationSummary {
  return { id: r.id, author: { ...r.author }, title: r.title, description: r.description, privacy: r.privacy, access: r.access, categories: r.categories, tags: r.tags, createdAt: r.createdAt, updatedAt: r.updatedAt, currentVersion: r.currentVersion, status: r.status, chart: { symbol: r.chart.symbol, interval: r.chart.interval }, boostCount: r.boosts.length, commentCount: r.comments?.filter(c => !c.deleted).length ?? Number((r as unknown as { commentCount?: number }).commentCount ?? 0), owned: r.author.id === viewer, boosted: !!viewer && r.boosts.includes(viewer), favorite: !!viewer && r.favorites.includes(viewer), canUse: canUsePublication(r, viewer, now) };
}
export class PublicationService {
  constructor(private store: PublicationStore = publicationStore(), private clock = Date.now, private resolveUser = resolvePublicationUser) {}
  async record(id: string, viewer?: string): Promise<PublicationRecord> {
    if (!publicationId(id)) throw new HttpError('Script not found.', 404);
    const r = await this.store.read(id);
    if (!r || r.status === 'deleted' || r.status === 'hidden' && r.author.id !== viewer && !isPublicationModerator(viewer)) throw new HttpError('Script not found.', 404);
    return r;
  }
  detail(r: PublicationRecord, viewer?: string, version = r.currentVersion): PublicationDetail {
    const v = r.versions.find(v => v.number === version);
    if (!v) throw new HttpError('Script version not found.', 404);
    const owner = r.author.id === viewer, moderator = isPublicationModerator(viewer);
    const editable = owner && (r.privacy === 'private' || this.clock() < r.createdAt + PUBLIC_EDIT_WINDOW);
    return { ...publicationSummary(r, viewer, this.clock()), instructions: r.instructions, license: r.license, selectedVersion: version, revision: r.revision, canEdit: editable, canDelete: editable, moderator, ...(r.access === 'open' || owner ? { source: v.source } : {}), versions: r.versions.map(({ number, notes, createdAt }) => ({ number, notes, createdAt })), comments: r.comments.filter(c => !c.deleted).slice(-100), ...(owner && r.access === 'invite-only' ? { grants: r.grants, requests: r.requests } : {}), ...(owner || moderator ? { moderationReason: r.moderationReason } : {}), ...(moderator ? { reports: r.reports } : {}) };
  }
  async list(filter: PublicationFilter) { const result = await this.store.list(filter); return { scripts: result.records.map(r => publicationSummary(r, filter.viewerId, this.clock())), hasMore: result.hasMore }; }
  async create(actor: PublicationAuthor, input: unknown): Promise<PublicationDetail> {
    const v = parseNewPublication(input), digest = hash(JSON.stringify(v));
    const existing = await this.store.findRequest(actor.id, v.requestId);
    if (existing) { if (existing.creationHash !== digest) throw new HttpError('This publication request has already been used.', 409); return this.detail(existing, actor.id); }
    const now = this.clock();
    const r: PublicationRecord = { ...v, id: randomUUID(), author: { ...actor }, creationHash: digest, createdAt: now, updatedAt: now, currentVersion: 1, revision: 1, status: 'published', versions: [{ number: 1, source: v.source, sourceHash: hash(v.source), notes: '', createdAt: now }], grants: [], requests: [], boosts: [], favorites: [], comments: [], reports: [] };
    // Do not retain source as a top-level metadata field.
    delete (r as unknown as Record<string, unknown>).source;
    try{await this.store.save(r,0);}catch(error){const retry=await this.store.findRequest(actor.id,v.requestId);if(retry&&retry.creationHash===digest)return this.detail(retry,actor.id);throw error;}
    return this.detail(r, actor.id);
  }
  async change(id: string, actor: PublicationAuthor, input: Record<string, unknown>): Promise<PublicationDetail> {
    const r = await this.record(id, actor.id), expected = r.revision, now = this.clock();
    const owner = r.author.id === actor.id, action = input.action;
    const requireOwner = () => { if (!owner) throw new HttpError('Only the author can change this publication.', 403); };
    const checkRevision = () => { if (input.revision !== expected) throw new HttpError('Publication changed. Refresh and try again.', 409); };
    if (action === 'edit' || action === 'delete') {
      requireOwner(); checkRevision();
      if (r.privacy === 'public' && now >= r.createdAt + PUBLIC_EDIT_WINDOW) throw new HttpError('Public publications can only be edited or deleted during their first 15 minutes. Publish a new version for code changes.', 409);
      if (action === 'delete') r.status = 'deleted';
      else {
        if ('privacy' in input || 'access' in input || 'source' in input || 'chart' in input) throw new HttpError('Privacy and visibility are fixed. Source and chart changes require a new version.', 400);
        r.title = publicationText(input.title, 'Title', 3, 100); r.description = publicationText(input.description, 'Description', 20, 10000); r.categories = publicationTags(input.categories, true); r.tags = publicationTags(input.tags);
        if (r.access === 'invite-only') r.instructions = publicationText(input.instructions, 'Author instructions', 10, 3000);
      }
    } else if (action === 'update') {
      requireOwner(); checkRevision();
      if ('privacy' in input && input.privacy !== r.privacy || 'access' in input && input.access !== r.access) throw new HttpError('Publication privacy and visibility cannot change.', 400);
      if(typeof input.source!=='string')throw new HttpError('Enter script source.',400);
      const source = input.source; assertSupportedCustomScript(source);
      if (hash(source) === r.versions.at(-1)!.sourceHash) throw new HttpError('Change the source code before publishing a new version.', 409);
      if (r.versions.length >= 200) throw new HttpError('Publication has reached its 200-version limit.', 400);
      const notes = publicationText(input.notes, 'Release notes', 10, 10000);
      if (input.keepChart !== true) r.chart = parsePublicationChart(input.chart);
      r.currentVersion++; r.versions.push({ number: r.currentVersion, source, sourceHash: hash(source), notes, createdAt: now });
    } else if (action === 'boost' || action === 'favorite') {
      if (typeof input.enabled !== 'boolean') throw new HttpError('Choose an enabled state.', 400);
      const field = action === 'boost' ? 'boosts' : 'favorites';
      r[field] = r[field].filter(id => id !== actor.id); if (input.enabled) r[field].push(actor.id);
      if (r[field].length > 10000) throw new HttpError('Publication interaction limit reached.', 429);
    } else if (action === 'comment') {
      if (!publicationId(input.id)) throw new HttpError('Invalid comment request.', 400);
      if (!r.comments.some(c => c.id === input.id)) {
        if (r.comments.length >= 1000) throw new HttpError('Comment limit reached.', 400);
        const parentId = input.parentId ?? null;
        if (parentId !== null && (!publicationId(parentId) || !r.comments.some(c => c.id === parentId && !c.deleted))) throw new HttpError('Reply target not found.', 400);
        r.comments.push({ id: input.id, author: { ...actor }, text: publicationText(input.text, 'Comment', 1, 2000), parentId, createdAt: now });
      }
    } else if (action === 'delete-comment') {
      const c = r.comments.find(c => c.id === input.id);
      if (!c || c.author.id !== actor.id && !owner && !isPublicationModerator(actor.id)) throw new HttpError('Comment not found.', 404);
      c.deleted = true;
    } else if (action === 'request-access') {
      if (r.access !== 'invite-only') throw new HttpError('This script does not require invitations.', 400);
      if (!r.requests.some(v => v.userId === actor.id && v.status === 'pending')) r.requests.push({ userId: actor.id, username: actor.username, createdAt: now, status: 'pending' });
    } else if (action === 'grant' || action === 'revoke' || action === 'decline') {
      requireOwner(); if (r.access !== 'invite-only') throw new HttpError('Access management is for invite-only scripts.', 400);
      const username = publicationText(input.username, 'Username', 3, 32).toLowerCase(), recipient = await this.resolveUser(username);
      if (!recipient) throw new HttpError('This username does not have an account.', 404);
      if (action === 'grant') {
        const expiresAt = input.expiresAt ?? null;
        if (expiresAt !== null && (!Number.isSafeInteger(expiresAt) || Number(expiresAt) <= now)) throw new HttpError('Choose a future access expiry.', 400);
        r.grants = r.grants.filter(g => g.userId !== recipient.id);
        if (r.grants.length >= 1000) throw new HttpError('Invitation limit reached.', 400);
        r.grants.push({ userId: recipient.id, username, expiresAt: expiresAt as number | null, createdAt: now });
      } else if (action === 'revoke') r.grants = r.grants.filter(g => g.userId !== recipient.id);
      for (const request of r.requests) if (request.userId === recipient.id) request.status = action === 'grant' ? 'granted' : 'declined';
    } else if (action === 'report') {
      if (!r.reports.some(report => report.userId === actor.id)) r.reports.push({ id: randomUUID(), userId: actor.id, reason: publicationText(input.reason, 'Report reason', 10, 2000), createdAt: now });
      if (r.reports.length > 1000) throw new HttpError('Report limit reached.', 400);
    } else if (action === 'hide' || action === 'restore') {
      if (!isPublicationModerator(actor.id)) throw new HttpError('Moderator access required.', 403);
      r.status = action === 'hide' ? 'hidden' : 'published'; r.moderationReason = publicationText(input.reason, 'Moderation reason', 10, 2000);
    } else throw new HttpError('Unknown publication action.', 400);
    r.revision++; if (['edit', 'update', 'hide', 'restore'].includes(String(action))) r.updatedAt = now;
    await this.store.save(r, expected);
    return this.detail(r, actor.id);
  }
  async sourceForRun(id: string, version: number, viewer?: string) {
    if(!publicationId(id))throw new HttpError('Script not found.',404);
    if(this.store.sourceForRun)return this.store.sourceForRun(id,version,viewer);
    const r = await this.record(id, viewer);
    if (!canUsePublication(r, viewer, this.clock())) throw new HttpError(r.status === 'hidden' ? 'This publication is hidden.' : 'Author approval is required to use this script.', 403);
    const v = r.versions.find(v => v.number === version); if (!v) throw new HttpError('Script version not found.', 404);
    return { source: v.source, authorId: r.author.id, sourceHash: v.sourceHash };
  }
}
