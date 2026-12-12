import { publicPage, pageMarkdown } from '@/lib/public-content';
import { absoluteUrl } from '@/lib/site';
import { strategyExample } from '@/lib/strategy-examples';
import { strategyMarkdown } from '@/lib/strategy-documentation';
export function generateStaticParams(){return [];}
export async function GET(_request:Request,{params}:{params:Promise<{segments:string[]}>}){const path='/'+(await params).segments.join('/');if(!path.endsWith('.md'))return new Response('Not found',{status:404});const canonical=path.slice(0,-3),page=publicPage(canonical),example=canonical.startsWith('/scripts/strategies/')?strategyExample(canonical.slice('/scripts/strategies/'.length)):undefined;if(!page&&!example)return new Response('Not found',{status:404});return new Response(page?pageMarkdown(page):strategyMarkdown(example!),{headers:{'Content-Type':'text/markdown; charset=utf-8','Cache-Control':'public, max-age=3600',Link:'<'+absoluteUrl(canonical)+'>; rel="canonical"','X-Robots-Tag':'noindex, follow'}});}
