import { PUBLIC_ANALYTICS_PATHS } from './site';
import { ORIGINAL_STRATEGY_SLUGS } from './strategy-example-ids';
export type AnalyticsPage = {
  page_path: string;
  page_title: string;
  page_location: string;
};
export { DEFAULT_GOOGLE_ANALYTICS_MEASUREMENT_ID } from './analytics-config';

export function googleAnalyticsMeasurementId(value: string | undefined | null): string | null {
  const id = value?.trim();
  return id && /^G-[A-Z0-9]+$/.test(id) ? id : null;
}

// Page labels deliberately exclude user names, private publication IDs, search
// text, authentication tokens and other URL parameters.
export function analyticsPage(pathname: string, origin: string): AnalyticsPage {
  const path = pathname.split(/[?#]/, 1)[0].replace(/\/$/, '') || '/';
  let page_path = '/other';
  let page_title = 'FirstChartView';
  if (path === '/') {
    page_path = '/'; page_title = 'FirstChartView — Chart workspace';
  } else if (path === '/home') {
    page_path = path; page_title = 'FirstChartView — Crypto charting software';
  } else if (path === '/chart') {
    page_path = path; page_title = 'FirstChartView — Chart workspace';
  } else if (PUBLIC_ANALYTICS_PATHS.includes(path)) {
    page_path = path; page_title = 'FirstChartView — ' + path.split('/').filter(Boolean).join(' / ').replaceAll('-', ' ');
  } else if (path === '/scripts') {
    page_path = path; page_title = 'FirstChartView — Community scripts';
  } else if (path === '/scripts/rules') {
    page_path = path; page_title = 'FirstChartView — Publishing rules';
  } else if (path === '/scripts/strategies') {
    page_path = path; page_title = 'FirstChartView — Strategy library';
  } else if (/^\/scripts\/strategies\/[^/]+$/.test(path)) {
    page_path = ORIGINAL_STRATEGY_SLUGS.some(slug=>path==='/scripts/strategies/'+slug) ? path : '/scripts/strategies/[slug]'; page_title = 'FirstChartView — Open-source strategy';
  } else if (/^\/scripts\/[^/]+$/.test(path)) {
    page_path = '/scripts/[id]'; page_title = 'FirstChartView — Script publication';
  } else if (/^\/u\/[^/]+\/scripts$/.test(path)) {
    page_path = '/u/[username]/scripts'; page_title = 'FirstChartView — Author scripts';
  } else if (path === '/account/reset') {
    page_path = path; page_title = 'FirstChartView — Password reset';
  }
  return { page_path, page_title, page_location: new URL(origin).origin + page_path };
}

export function analyticsReferrer(referrer: string): string {
  try {
    const url = new URL(referrer);
    return /^https?:$/.test(url.protocol) ? url.origin + '/' : '';
  } catch {
    return '';
  }
}

// Only public campaigns we distribute are accepted. Arbitrary URL values can
// contain private script names or authentication data and must stay out of GA.
export function analyticsAttribution(referrer: string, search: string) {
  const page_referrer = analyticsReferrer(referrer);
  const parameters: Record<string, string | boolean> = {
    page_referrer,
    ignore_referrer: page_referrer === 'https://accounts.google.com/',
  };
  const query = new URLSearchParams(search);
  const source = query.get('utm_source'), medium = query.get('utm_medium'), campaign = query.get('utm_campaign');
  if (source && ['reddit', 'x', 'discord'].includes(source)
      && medium && ['social', 'referral'].includes(medium)
      && campaign && ['firstchartview-launch', 'ema-crossover-guide', 'chart-replay-guide', 'paper-trading-guide'].includes(campaign)) {
    parameters.campaign_source = source;
    parameters.campaign_medium = medium;
    parameters.campaign_name = campaign;
  }
  return parameters;
}
