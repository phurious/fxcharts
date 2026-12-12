import { database } from './database';
import { supabaseAdmin, supabaseAuthEnabled, supabaseHistoryEnabled, databaseError } from './supabase';
import { HttpError } from './http';
import { requiresCloudStorage } from './community-storage';
import type { PublicationRecord } from '../lib/publications';
export type PublicationFilter = { viewerId?: string; scope?: string; query?: string; author?: string; access?: string; category?: string; sort?: string; page?: number; moderator?: boolean };
export interface PublicationStore {
  read(id: string): Promise<PublicationRecord | null>;
  findRequest(owner: string, requestId: string): Promise<PublicationRecord | null>;
  list(filter: PublicationFilter): Promise<{ records: PublicationRecord[]; hasMore: boolean }>;
  save(record: PublicationRecord, expected: number): Promise<void>;
  sourceForRun?(id:string,version:number,viewer?:string):Promise<{source:string;sourceHash:string;authorId:string}>;
}
const initialized = new WeakSet<object>();
export class SQLitePublicationStore implements PublicationStore {
  constructor(private db = database()) {
    if (!initialized.has(db)) { db.exec('CREATE TABLE IF NOT EXISTS script_publications (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, request_id TEXT NOT NULL, revision INTEGER NOT NULL, record TEXT NOT NULL, UNIQUE(owner_id,request_id)); CREATE INDEX IF NOT EXISTS publication_owner ON script_publications(owner_id);'); initialized.add(db); }
  }
  async read(id: string) { const row = this.db.prepare('SELECT record FROM script_publications WHERE id=?').get(id); return row ? JSON.parse(String(row.record)) as PublicationRecord : null; }
  async findRequest(owner: string, requestId: string) { const row = this.db.prepare('SELECT record FROM script_publications WHERE owner_id=? AND request_id=?').get(owner, requestId); return row ? JSON.parse(String(row.record)) as PublicationRecord : null; }
  async list(filter: PublicationFilter) {
    const all = this.db.prepare('SELECT record FROM script_publications').all().map(r => JSON.parse(String(r.record)) as PublicationRecord);
    const matches = all.filter(r => {
      if (r.status === 'deleted' || r.status === 'hidden' && !(filter.moderator || filter.scope === 'mine' && r.author.id === filter.viewerId)) return false;
      const visible = r.privacy === 'public' || filter.scope === 'mine' && r.author.id === filter.viewerId || filter.scope === 'favorites' && !!filter.viewerId && r.favorites.includes(filter.viewerId) || !!filter.author && r.author.id === filter.viewerId || filter.moderator;
      return visible && (filter.scope !== 'mine' || r.author.id === filter.viewerId) && (filter.scope !== 'favorites' || !!filter.viewerId && r.favorites.includes(filter.viewerId)) && (!filter.author || r.author.username === filter.author) && (!filter.access || r.access === filter.access) && (!filter.category || r.categories.includes(filter.category)) && (!filter.query || (r.title + ' ' + r.description + ' ' + r.tags.join(' ') + ' ' + r.author.username).toLowerCase().includes(filter.query.toLowerCase()));
    }).sort((a, b) => filter.sort === 'popular' ? b.boosts.length - a.boosts.length || b.updatedAt - a.updatedAt : b.updatedAt - a.updatedAt);
    const start = (filter.page ?? 0) * 24;
    return { records: matches.slice(start, start + 24), hasMore: matches.length > start + 24 };
  }
  async save(record: PublicationRecord, expected: number) {
    if (expected === 0) {
      try { const result=this.db.prepare("INSERT INTO script_publications SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM script_publications WHERE owner_id=? AND json_extract(record,'$.status')<>'deleted')<100").run(record.id, record.author.id, record.requestId, record.revision, JSON.stringify(record),record.author.id);if(!result.changes)throw new HttpError('Save up to 100 publications per account.',400); }
      catch(error) { if(error instanceof HttpError)throw error;throw new HttpError('Publication already exists. Refresh and try again.', 409); }
    } else {
      const result = this.db.prepare('UPDATE script_publications SET revision=?,record=? WHERE id=? AND owner_id=? AND revision=?').run(record.revision, JSON.stringify(record), record.id, record.author.id, expected);
      if (!result.changes) throw new HttpError('Publication changed. Refresh and try again.', 409);
    }
  }
}
export class SupabasePublicationStore implements PublicationStore {
  async sourceForRun(id:string,version:number,viewer?:string){const {data,error}=await supabaseAdmin().rpc('script_publication_run_source',{p_id:id,p_version:version,p_viewer:viewer??null});if(error?.code==='42501')throw new HttpError('Author approval is required to use this script.',403);if(error?.code==='P0002')throw new HttpError('Published script is unavailable.',404);databaseError(error);return data as {source:string;sourceHash:string;authorId:string};}
  async read(id: string) { const { data, error } = await supabaseAdmin().rpc('script_publication_read', { p_id: id }); databaseError(error); return data as PublicationRecord | null; }
  async findRequest(owner: string, requestId: string) { const { data, error } = await supabaseAdmin().rpc('script_publication_request', { p_owner: owner, p_request_id: requestId }); databaseError(error); return data as PublicationRecord | null; }
  async list(filter: PublicationFilter) { const { data, error } = await supabaseAdmin().rpc('script_publication_list', { p_filter: filter }); databaseError(error); return data as { records: PublicationRecord[]; hasMore: boolean }; }
  async save(record: PublicationRecord, expected: number) { const { error } = await supabaseAdmin().rpc('script_publication_save', { p_record: record, p_expected: expected }); if (error?.code === '40001') throw new HttpError('Publication changed. Refresh and try again.', 409); databaseError(error); }
}
export function publicationStore(): PublicationStore {
  const backend = process.env.FIRSTCHARTVIEW_PUBLICATIONS_BACKEND;
  return requiresCloudStorage() || backend === 'supabase' || backend !== 'sqlite' && (supabaseAuthEnabled() || supabaseHistoryEnabled()) ? new SupabasePublicationStore() : new SQLitePublicationStore();
}
