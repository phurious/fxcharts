import { pageMarkdown, publicPage } from '@/lib/public-content';
import { absoluteUrl } from '@/lib/site';
export function GET() {
  return new Response(pageMarkdown(publicPage('/pricing')!), { headers: {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
    Link: '<' + absoluteUrl('/pricing') + '>; rel="canonical"',
    'X-Robots-Tag': 'noindex, follow',
  } });
}
