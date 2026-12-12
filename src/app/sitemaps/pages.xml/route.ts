import { staticSitemapXml } from '@/lib/sitemaps';
export function GET(){return new Response(staticSitemapXml(),{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=3600'}});}
