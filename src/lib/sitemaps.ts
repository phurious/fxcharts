import { PUBLIC_PAGES } from './public-content';
import { absoluteUrl, CONTENT_UPDATED, SEARCH_WORKFLOWS_UPDATED } from './site';
export const xmlEscape=(value:string)=>value.replace(/[<>&"']/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[char]!));
export const STATIC_PUBLIC_PATHS=['/','/home',...PUBLIC_PAGES.map(p=>p.path)];
export function sitemapXml(entries:{path:string;updated?:string}[]) {return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+entries.map(entry=>'<url><loc>'+xmlEscape(absoluteUrl(entry.path))+'</loc>'+(entry.updated?'<lastmod>'+xmlEscape(entry.updated)+'</lastmod>':'')+'</url>').join('')+'</urlset>';}
export const staticSitemapEntries=()=>STATIC_PUBLIC_PATHS.map(path=>({path,updated:path==='/'?SEARCH_WORKFLOWS_UPDATED:PUBLIC_PAGES.find(page=>page.path===path)?.updatedAt??CONTENT_UPDATED}));
export const staticSitemapXml=()=>sitemapXml(staticSitemapEntries());
export const staticSitemapLastModified=()=>staticSitemapEntries().reduce((latest,entry)=>entry.updated>latest?entry.updated:latest,CONTENT_UPDATED);
export function publicationSitemapEntries(rows:{id:string;updatedAt:number;author:string}[],completeAuthorList:boolean) {
  const entries=rows.map(row=>({path:'/scripts/'+row.id,updated:new Date(Number(row.updatedAt)).toISOString()}));
  // An incomplete publication shard cannot establish an author's latest change.
  // Author pages remain discoverable through ordinary links in that case.
  if(completeAuthorList) {
    const authors=new Map<string,number>();
    for(const row of rows) if(/^[a-z0-9_]{3,32}$/.test(row.author)) authors.set(row.author,Math.max(authors.get(row.author)??0,Number(row.updatedAt)));
    entries.push(...[...authors].map(([author,updated])=>({path:'/u/'+author+'/scripts',updated:new Date(updated).toISOString()})));
  }
  return entries;
}
