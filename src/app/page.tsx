import { AccountApp } from '@/components/account-app';
import { jsonLd, pageMetadata, websiteSchema } from '@/lib/seo';
import { LEGACY_CHART_KEYS } from '@/lib/site';

export async function generateMetadata({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  return pageMetadata('FirstChartView | Free crypto charting software', undefined, '/',
    !LEGACY_CHART_KEYS.some(key => query[key] !== undefined));
}

export default function Page() {
  return <><AccountApp/><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(websiteSchema) }}/></>;
}
