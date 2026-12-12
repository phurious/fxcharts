import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod/v4';
import { productCatalog, strategyCatalog } from '@/lib/ai-catalog';
import { PUBLIC_PAGES, pageMarkdown } from '@/lib/public-content';
import { STRATEGY_EXAMPLES } from '@/lib/strategy-examples';
import { MCP_SERVER_INFO } from '@/lib/mcp-discovery';
import { SITE_ORIGIN, absoluteUrl } from '@/lib/site';

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const jsonResult = (value: Record<string, unknown>) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], structuredContent: value });

// This server imports only the public documentation and original example
// library. It cannot read publication stores, sessions, broker APIs or files.
export function createPublicMcpServer() {
  const server = new McpServer(MCP_SERVER_INFO, {
    instructions: 'Read-only FirstChartView product documentation and original MIT examples. No user workspaces, community publication source, live market data or order execution. Check the documented coverage and limitations before using an example.',
  });
  server.registerTool('get_product_facts', { description: 'Read current FirstChartView capabilities, pricing and data-source limitations.', inputSchema: {}, annotations: readOnly }, async () => jsonResult(productCatalog));
  server.registerTool('search_documentation', {
    description: 'Search public product pages and guides. Returns canonical links and excerpts, not trading advice.',
    inputSchema: { query: z.string().trim().min(1).max(200), limit: z.number().int().min(1).max(10).default(5) }, annotations: readOnly,
  }, async ({ query, limit }) => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const results = PUBLIC_PAGES.map(page => {
      const title = page.title.toLowerCase(), text = pageMarkdown(page).toLowerCase();
      const score = terms.reduce((score, term) => score + (title.includes(term) ? 3 : text.includes(term) ? 1 : 0), 0);
      return { page, score };
    }).filter(result => result.score > 0).sort((a, b) => b.score - a.score).slice(0, limit)
      .map(({ page }) => ({ title: page.title, url: absoluteUrl(page.path), excerpt: page.intro, description: page.description }));
    return jsonResult({ results });
  });
  server.registerTool('get_public_document', {
    description: 'Read a public product page or guide as Markdown. Accepts only listed public document paths.',
    inputSchema: { path: z.enum(PUBLIC_PAGES.map(page => page.path) as [string, ...string[]]) }, annotations: readOnly,
  }, async ({ path }) => {
    const page = PUBLIC_PAGES.find(page => page.path === path)!;
    return jsonResult({ url: absoluteUrl(path), title: page.title, markdown: pageMarkdown(page) });
  });
  server.registerTool('get_strategy_example', {
    description: 'Read one of the five original MIT strategy examples and its chart link. Does not read user scripts or evaluate profitability.',
    inputSchema: { slug: z.enum(STRATEGY_EXAMPLES.map(example => example.slug) as [string, ...string[]]) }, annotations: readOnly,
  }, async ({ slug }) => {
    const example = STRATEGY_EXAMPLES.find(example => example.slug === slug)!;
    return jsonResult({ ...strategyCatalog.strategies.find(example => example.slug === slug)!, sourceCode: example.source });
  });
  for (const [name, path, value] of [
    ['product-facts', '/ai/product.json', productCatalog],
    ['strategy-catalog', '/ai/strategies.json', strategyCatalog],
  ] as const) {
    const uri = absoluteUrl(path);
    server.registerResource(name, uri, { mimeType: 'application/json' }, async () => ({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(value) }] }));
  }
  for (const page of PUBLIC_PAGES) {
    const uri = absoluteUrl(page.path);
    server.registerResource(page.path.slice(1).replaceAll('/', '-'), uri, { title: page.title, description: page.description, mimeType: 'text/markdown' }, async () => ({ contents: [{ uri, mimeType: 'text/markdown', text: pageMarkdown(page) }] }));
  }
  return server;
}

function rpcError(status: number, message: string, extraHeaders?: Record<string, string>) {
  return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message } }, { status, headers: { 'Cache-Control': 'no-store', ...extraHeaders } });
}
// An inexpensive process-wide budget without DB writes or IP/session storage.
// Discovery cards are independently cacheable and do not consume this budget.
let budgetStart = 0, requests = 0;
export async function publicMcpRequest(request: Request) {
  const origin = request.headers.get('origin');
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(new URL(request.url).origin);
  if (origin && origin !== SITE_ORIGIN && !(local && origin === new URL(request.url).origin)) {
    return rpcError(403, 'Origin is not allowed');
  }
  if (request.method !== 'POST') return rpcError(405, 'Use POST for stateless MCP requests; see /mcp/server-card for connection details.', { Allow: 'POST' });
  const now = Date.now();
  if (now - budgetStart >= 60000) { budgetStart = now; requests = 0; }
  if (++requests > 600) return rpcError(429, 'Public MCP request limit reached', { 'Retry-After': String(Math.ceil((budgetStart + 60000 - now) / 1000)) });
  const server = createPublicMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 32768 });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return rpcError(500, 'Public MCP request failed');
  } finally { await server.close(); }
}
