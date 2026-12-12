import { notFound } from 'next/navigation';
import { PUBLIC_PAGES, publicPage } from '@/lib/public-content';
import { pageMetadata } from '@/lib/seo';
import { PublicContentPage } from '@/components/public-content-page';
export const dynamicParams = false;
export function generateStaticParams() { return PUBLIC_PAGES.map(page=>({segments:page.path.slice(1).split('/')})); }
export async function generateMetadata({params}:{params:Promise<{segments:string[]}>}) { const page=publicPage('/'+(await params).segments.join('/'));return page? pageMetadata(page.searchTitle??page.title,page.description,page.path):pageMetadata('Page not found',undefined,'/',false); }
export default async function Page({params}:{params:Promise<{segments:string[]}>}) { const page=publicPage('/'+(await params).segments.join('/'));if(!page)notFound();return <PublicContentPage page={page}/>; }
