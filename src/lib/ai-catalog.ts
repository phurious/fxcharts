import { PUBLIC_PAGES, pageMarkdown } from './public-content';
import { SITE_DESCRIPTION, SITE_NAME, SITE_ORIGIN, absoluteUrl } from './site';

export const productCatalog = {
  name: SITE_NAME,
  url: SITE_ORIGIN,
  openChart: absoluteUrl('/'),
  overview: absoluteUrl('/about'),
  description: SITE_DESCRIPTION,
  updatedAt: '2026-12-12',
  license: 'Apache-2.0',
  capabilities: {
    cryptoCharts: 'public crypto exchange adapters',
    drawings: 'local-first workspaces',
    replay: 'available',
    paperTrading: 'simulated only',
    backtesting: 'built-in EMA crossover simulation',
    customScripting: 'independent JavaScript API in preparation',
  },
  limitations: [
    'No private market-data relay or vendor credentials are bundled',
    'No broker account connection or real-money order routing',
    'Exchange terms and data permissions remain the operator responsibility',
    'Simulated results are not investment advice',
  ],
  historicalData: 'Fetched from the selected exchange on demand; no shared archive is bundled.',
  documentation: PUBLIC_PAGES.map(page => ({ title: page.title, url: absoluteUrl(page.path) })),
};

export type CommunityStrategy = { slug: string; name: string; description: string; page: string; source: string };
export const strategyCatalog: { name: string; updatedAt: string; scope: string; strategies: CommunityStrategy[] } = { name: SITE_NAME, updatedAt: '2026-12-12', scope: 'No published-script runtime in community edition', strategies: [] };
export function llmsText() {
  return `# ${SITE_NAME}\n\n${SITE_DESCRIPTION}\n\nThis is self-hosted open-source crypto charting software. It does not include vendor data relays, broker credentials, or real-money execution.\n\n` + PUBLIC_PAGES.map(page => `- [${page.title}](${absoluteUrl(page.path)}): ${page.description}`).join('\n') + '\n';
}
export function fullDocumentation() { return PUBLIC_PAGES.map(page => pageMarkdown(page)+'\n').join('---\n\n'); }
export const openApi = {
  openapi: '3.1.0',
  info: { title: SITE_NAME+' public documentation', version: '0.1.0', description: 'Read-only product and self-hosting documentation.' },
  servers: [{ url: SITE_ORIGIN }],
  paths: { '/ai/product.json': { get: { operationId: 'getProductFacts', responses: { 200: { description: 'Product facts' } } } } },
};
