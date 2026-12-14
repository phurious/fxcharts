import type { Metadata } from 'next';
import { SITE_ORIGIN } from '@/lib/site';
import { pageMetadata } from '@/lib/seo';
import './marketing.css';
import '@fontsource-variable/inter';
import './globals.css';
import './account.css';
import './supercharts.css';
import './chart-layouts.css';
import './reference-match.css';
import './drawing-tools.css';
import './popups.css';
import './typography.css';
import './advanced-chart.css';
import './order-ticket.css';
import './paper-trading.css';
import './workspace-panels.css';
import './non-chart-pages.css';
import './watchlists.css';
import './chart-context.css';
import './color-picker.css';
import './backtesting.css';
import './strategy-examples.css';
import './agent-readiness.css';
import './mobile-chart.css';

export const metadata: Metadata = {...pageMetadata('FirstChartView | Free crypto charting software'),metadataBase:new URL(SITE_ORIGIN),icons:{icon:'/icon.svg',apple:'/brand/apple-touch-icon.png'},verification:{google:process.env.GOOGLE_SITE_VERIFICATION||undefined,...(process.env.BING_SITE_VERIFICATION?{other:{'msvalidate.01':process.env.BING_SITE_VERIFICATION}}:{})}};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><head><link rel="help" href="/docs" title="FirstChartView documentation" /></head><body>{children}</body></html>;
}
