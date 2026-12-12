import type { Metadata } from 'next';
import { SITE_NAME, SITE_ORIGIN, SITE_DESCRIPTION, CONTACT_URL, absoluteUrl, PUBLIC_ANALYTICS_PATHS } from './site';
import { strategyExample } from './strategy-examples';
export function pageMetadata(title: string, description = SITE_DESCRIPTION, path = '/', index = true): Metadata {
  const fullTitle = title.includes(SITE_NAME) ? title : title + ' | ' + SITE_NAME;
  const types: Record<string, string> | undefined = path === '/' ? { 'text/plain': absoluteUrl('/llms.txt'), 'text/markdown': absoluteUrl('/index.md') } : path === '/pricing' ? { 'text/markdown': absoluteUrl('/pricing.md') } : PUBLIC_ANALYTICS_PATHS.includes(path) || path.startsWith('/scripts/strategies/') && strategyExample(path.slice('/scripts/strategies/'.length)) ? { 'text/markdown': absoluteUrl('/docs-text' + path + '.md') } : undefined;
  return { title: { absolute: fullTitle }, description, alternates: { canonical: absoluteUrl(path), ...(types ? { types } : {}) }, robots: { index, follow: index },
    openGraph: { type:'website',siteName:SITE_NAME,locale:'en_US',title:fullTitle,description,url:absoluteUrl(path),images:[{url:absoluteUrl('/brand/social-preview.png'),width:1200,height:630,alt:'FirstChartView crypto chart workspace'}] },
    twitter: { card:'summary_large_image',title:fullTitle,description,images:[absoluteUrl('/brand/social-preview.png')] } };
}
export function jsonLd(value: unknown) { return JSON.stringify(value).replace(/[<>&]/g,char=>String.fromCharCode(92)+'u'+char.charCodeAt(0).toString(16).padStart(4,'0')); }
export const websiteSchema = { '@context':'https://schema.org','@graph':[
  {'@type':'Person','@id':SITE_ORIGIN+'/#creator',name:'LORDPRATAP',url:CONTACT_URL,sameAs:[CONTACT_URL]},
  {'@type':'Organization','@id':SITE_ORIGIN+'/#publisher',name:SITE_NAME,url:SITE_ORIGIN,logo:absoluteUrl('/icon.svg'),description:SITE_DESCRIPTION,contactPoint:{'@type':'ContactPoint',contactType:'Customer support and product feedback',url:CONTACT_URL}},
  {'@type':'WebSite','@id':SITE_ORIGIN+'/#website',name:SITE_NAME,url:SITE_ORIGIN,description:SITE_DESCRIPTION,publisher:{'@id':SITE_ORIGIN+'/#publisher'}},
  {'@type':'SoftwareApplication','@id':SITE_ORIGIN+'/#app',name:SITE_NAME,url:SITE_ORIGIN,applicationCategory:'FinanceApplication',operatingSystem:'Web browser',description:SITE_DESCRIPTION,author:{'@id':SITE_ORIGIN+'/#creator'},offers:{'@type':'Offer',price:'0',priceCurrency:'USD',description:'Core crypto workspace.'}}
] };
export function breadcrumbSchema(items: {name:string;path:string}[]) { return {'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:items.map((item,index)=>({'@type':'ListItem',position:index+1,name:item.name,item:absoluteUrl(item.path)}))}; }
