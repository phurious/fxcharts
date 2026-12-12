import { absoluteUrl } from '@/lib/site';
import { xmlEscape, staticSitemapLastModified } from '@/lib/sitemaps';
export const dynamic='force-dynamic';
export async function GET() {
  const entries = [{url:absoluteUrl('/sitemaps/pages.xml'),updated:staticSitemapLastModified()}];
  return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + entries.map(entry => '<sitemap><loc>' + xmlEscape(entry.url) + '</loc>'+(entry.updated?'<lastmod>'+xmlEscape(entry.updated)+'</lastmod>':'')+'</sitemap>').join('') + '</sitemapindex>', { headers: {
    'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=60',
  } });
}
