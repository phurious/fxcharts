import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { database } from './database';
import { publicationStore, SQLitePublicationStore, SupabasePublicationStore, type PublicationFilter } from './publication-store';
import { databaseError, supabaseAdmin } from './supabase';
import { publicationSummary } from './publications';
import { publicationId, type PublicationDetail, type PublicationRecord, type PublicationSummary } from '../lib/publications';
import { PUBLIC_LIST_TIMEOUT_MS } from './public-list-resilience';
export const PUBLIC_CONTENT_TAG='fcv-public-publications';
export type PublicPublicationState={visibility:'public'|'unlisted'|'hidden'|'missing';publication?:PublicationDetail};
export function publicProjection(record:PublicationRecord|null):PublicPublicationState {
  if(!record||record.status==='deleted')return {visibility:'missing'};
  if(record.status==='hidden')return {visibility:'hidden'};
  if(record.privacy!=='public')return {visibility:'unlisted'};
  const version=record.versions.find(v=>v.number===record.currentVersion);
  return {visibility:'public',publication:{...publicationSummary(record),instructions:record.instructions,license:record.license,selectedVersion:record.currentVersion,revision:record.revision,canEdit:false,canDelete:false,moderator:false,versions:record.versions.map(v=>({number:v.number,notes:v.notes,createdAt:v.createdAt})),comments:[],...(record.access==='open'&&version?{source:version.source}:{})}};
}
function isCloud() { return publicationStore() instanceof SupabasePublicationStore; }
export const publicPublication=cache(async(id:string):Promise<PublicPublicationState>=>{
  if(!publicationId(id))return {visibility:'missing'};
  if(isCloud()){const {data,error}=await supabaseAdmin().rpc('script_publication_seo_read',{p_id:id});databaseError(error);return data as PublicPublicationState;}
  const store=new SQLitePublicationStore();return publicProjection(await store.read(id));
});
export type PublicFilter=Pick<PublicationFilter,'query'|'author'|'access'|'category'|'sort'|'page'>;
async function loadList(filter:PublicFilter):Promise<{scripts:PublicationSummary[];hasMore:boolean}> {
  if(isCloud()){const {data,error}=await supabaseAdmin().rpc('script_publication_seo_list',{p_filter:filter}).abortSignal(AbortSignal.timeout(PUBLIC_LIST_TIMEOUT_MS));databaseError(error);return data;}
  const result=await new SQLitePublicationStore().list({...filter,scope:'community'});
  return {scripts:result.records.filter(record=>record.privacy==='public'&&record.status==='published').map(record=>publicationSummary(record)),hasMore:result.hasMore};
}
export const publicPublicationList=unstable_cache(loadList,['fcv-public-list-v1'],{revalidate:300,tags:[PUBLIC_CONTENT_TAG]});
export type PublicSitemapPage={rows:{id:string;updatedAt:number;author:string}[];count:number};
async function loadSitemap(page:number):Promise<PublicSitemapPage> {
  if(!Number.isSafeInteger(page)||page<0||page>49999)throw Error('Invalid sitemap page');
  if(isCloud()){const {data,error}=await supabaseAdmin().rpc('script_publication_seo_sitemap',{p_page:page});databaseError(error);return data;}
  new SQLitePublicationStore();const db=database();
  const where="json_extract(record,'$.privacy')='public' AND json_extract(record,'$.status')='published'";
  const rows=db.prepare("SELECT id,json_extract(record,'$.updatedAt') AS updatedAt,json_extract(record,'$.author.username') AS author FROM script_publications WHERE "+where+" ORDER BY id LIMIT 1000 OFFSET ?").all(page*1000) as PublicSitemapPage['rows'];
  const count=Number((db.prepare('SELECT count(*) AS total FROM script_publications WHERE '+where).get() as {total:number}).total);return {rows,count};
}
export const publicSitemapPage=unstable_cache(loadSitemap,['fcv-public-sitemap-v1'],{revalidate:300,tags:[PUBLIC_CONTENT_TAG]});
