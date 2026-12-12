import { type ContentSection, type PublicPage } from './site';

const section = (title: string, paragraphs: string[], links?: [string, string][]): ContentSection => ({ title, paragraphs, links: links?.map(([label, href]) => ({ label, href })) });
const page = (path: string, title: string, description: string, intro: string, category: PublicPage['category'], sections: ContentSection[]): PublicPage => ({ path, title, description, intro, category, sections, updatedAt: '2026-12-12' });

export const CRYPTO_EXAMPLE_CHART = '/?symbol=binance%3ABTC%2FUSDT&interval=15';
export const PUBLIC_PAGES: PublicPage[] = [
  page('/about', 'About FirstChartView Community', 'An open, self-hosted crypto chart workspace.', 'FirstChartView Community is an independent open-source project for charting and research.', 'product', [
    section('What it includes', ['The community edition focuses on crypto exchange charts, drawings, indicators, replay, paper trading, and transparent backtesting tools.', 'It is self-hosted software: operators choose their own infrastructure and optional cloud-sync provider.']),
    section('What it does not include', ['It does not ship private market-data relays, broker credentials, real-money order routing, or third-party vendor tokens.']),
  ]),
  page('/features', 'Crypto charting features', 'Crypto charts, drawings, replay, paper trading, and backtesting.', 'Use FirstChartView Community as a personal crypto research workspace.', 'feature', [
    section('Chart workspace', ['Use supported public crypto exchange adapters, save local layouts, add drawings and technical indicators, and review historical candles.']),
    section('Simulation tools', ['Paper trading and backtests are simulations for research. They do not place real orders and are not investment advice.']),
  ]),
  page('/docs', 'FirstChartView Community documentation', 'Self-hosting, data-source, and safety documentation.', 'Documentation for operating a community instance responsibly.', 'docs', [
    section('Data sources', ["Exchange adapters do not grant redistribution rights. Review the selected provider's terms, limits, and market-data permissions."], [['Data-source policy', '/docs/data-sources']]),
    section('Custom scripting', ['The previous compatible-script runtime is not part of this edition. An independent JavaScript strategy API is being prepared.']),
  ]),
  page('/docs/data-sources', 'Data-source policy', 'Rules for using exchange data with a self-hosted FirstChartView Community instance.', 'Connect only to data sources you are authorized to use.', 'docs', [
    section('Operator responsibility', ['Each operator is responsible for exchange API terms, regional availability, rate limits, data permissions, and branding requirements.', 'Do not add private vendor feeds, captured traffic, or shared credentials to an instance or a contribution.']),
  ]),
  page('/pricing', 'FirstChartView Community pricing', 'The source code is free and self-hosted; infrastructure and data-provider costs are separate.', 'There is no hosted subscription included with this repository.', 'product', [
    section('Software and operating costs', ['The project source is licensed under Apache-2.0. Hosting, optional cloud storage, and any data-provider plan are selected and paid for by the operator.']),
  ]),
  page('/terms', 'Terms and disclaimers', 'Terms for a self-hosted crypto charting and simulation workspace.', 'Use market data and simulations responsibly.', 'docs', [
    section('No investment advice', ['Charts, indicators, paper trades, and backtests are research tools. They are not investment advice or a prediction of future performance.']),
    section('Third-party services', ['Exchange APIs, cloud providers, and other dependencies are governed by their own terms.']),
  ]),
  page('/privacy', 'Privacy', 'Privacy expectations for self-hosted FirstChartView Community instances.', 'The operator controls any optional account and analytics configuration.', 'docs', [
    section('Local-first defaults', ['Workspaces are stored in the browser by default. Optional cloud sync is configured by the operator in their own project.']),
    section('No shared analytics', ['This repository contains no shared analytics property or user telemetry endpoint.']),
  ]),
];

export const publicPage = (path: string) => PUBLIC_PAGES.find(item => item.path === path);
export function pageMarkdown(value: PublicPage) {
  const lines = ['# '+value.title, '', value.intro, ''];
  for (const item of value.sections) {
    lines.push('## '+item.title, '', ...item.paragraphs, '');
    for (const link of item.links ?? []) lines.push('- ['+link.label+']('+link.href+')');
    if (item.links?.length) lines.push('');
  }
  return lines.join('\n').trim()+'\n';
}
