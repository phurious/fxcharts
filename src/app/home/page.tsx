import { ProductHome } from '@/components/product-home';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('Explore FirstChartView crypto charting', undefined, '/home');
export default function Page() { return <ProductHome/>; }
