import { productCatalog, strategyCatalog } from './ai-catalog';
import { CONTACT_URL, SITE_DESCRIPTION, SITE_NAME, absoluteUrl } from './site';

// Negotiation is based on Accept, never on a guessed bot identity. Specific
// q=0 exclusions override wildcards; HTML wins equal explicit preferences.
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const ranges = accept.toLowerCase().split(',').map(range => {
    const [type, ...params] = range.trim().split(';').map(part => part.trim());
    const quality = params.find(param => param.startsWith('q='))?.slice(2);
    const valid = quality === undefined || /^(0(\.\d{0,3})?|1(\.0{0,3})?)$/.test(quality);
    return { type, q: valid ? Number(quality ?? 1) : 0 };
  });
  const preference = (type: string) => {
    const matches = [type, type.split('/')[0] + '/*', '*/*'];
    for (const [index, match] of matches.entries()) {
      const selected = ranges.filter(range => range.type === match);
      if (selected.length) return { q: Math.max(...selected.map(range => range.q)), specificity: 2 - index };
    }
    return { q: 0, specificity: -1 };
  };
  const markdown = preference('text/markdown'), html = preference('text/html');
  return ranges.some(range => range.type === 'text/markdown' && range.q > 0) &&
    (markdown.q > html.q || (markdown.q === html.q && markdown.specificity > html.specificity));
}

export function homepageMarkdown() {
  return '# ' + SITE_NAME + '\n\n' + SITE_DESCRIPTION +
    '\n\nCanonical page: ' + absoluteUrl('/') + '\nUpdated: ' + productCatalog.updatedAt +
    '\n\n[Open the chart](' + absoluteUrl('/') + '). The normal homepage opens the interactive chart directly and requires JavaScript. Binance BTC/USDT is the default. Google sign-in saves your own drawings, scripts and workspace; charts can be opened as a guest.\n\n' +
    '## Current capabilities\n\n' + Object.entries(productCatalog.capabilities).map(([name, value]) => '- ' + name + ': ' + value).join('\n') +
    '\n\n## Pricing and limits\n\nThe core crypto workspace is free (USD 0). Broker accounts and data subscriptions have separate requirements.\n\n' +
    productCatalog.limitations.map(limit => '- ' + limit).join('\n') +
    '\n\nHistorical data: ' + productCatalog.historicalData + '.\n\n' +
    '## Original example strategies\n\n' + strategyCatalog.strategies.map(example => '- [' + example.name + '](' + example.page + '): ' + example.description + ' (MIT). [Read source](' + example.source + ').').join('\n') +
    '\n\n## Documentation and company information\n\n' + [
      ['Product overview', '/home'], ['Data coverage', '/docs/data-sources'], ['CustomScript compatibility', '/docs/customScript-compatibility'],
      ['Pricing', '/pricing'], ['About', '/about'], ['Contact', '/contact'], ['Terms', '/terms'], ['Privacy', '/privacy'],
      ['Agent documentation', '/llms.txt'], ['Public API and MCP setup', '/docs/public-api'], ['MCP Server Card', '/mcp/server-card'],
    ].map(([name, path]) => '- [' + name + '](' + absoluteUrl(path) + ')').join('\n') +
    '\n\nPublic feedback: [@LORDPRATAP on X](' + CONTACT_URL + ').\n';
}

export function markdownResponse(head = false, negotiated = false) {
  return new Response(head ? null : homepageMarkdown(), { headers: {
    'Content-Type': 'text/markdown; charset=utf-8',
    // Root HTML has request-specific noindex variants. Avoid a shared cache
    // confusing them with the negotiated, public product representation.
    'Cache-Control': negotiated ? 'private, no-store' : 'public, max-age=3600',
    'Vary': 'Accept',
    'Link': '<' + absoluteUrl('/') + '>; rel="canonical"',
    ...(negotiated ? {} : { 'X-Robots-Tag': 'noindex, follow' }),
  } });
}
