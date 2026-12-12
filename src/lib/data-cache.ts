export const DATA_CACHE_SECONDS = { market: 5, history: 300, historyInfo: 5, symbols: 3600, intel: 5, trades: 2 } as const;

export function browserDataHeaders(seconds: number): Record<string, string> {
  return { 'Cache-Control': seconds > 0 ? `private, max-age=${seconds}, must-revalidate` : 'no-store' };
}

const marketPaths = new Set(['/api/market', '/api/history', '/api/symbols', '/api/market-intel', '/api/chart-trades']);

export function dataRequestCache(url: string, options: Pick<RequestInit, 'method' | 'cache'> = {}): RequestCache {
  // Account data and mutations must remain uncached even when a caller asks
  // for force-cache. Only these public market paths use the browser HTTP cache.
  if (!['GET', 'HEAD'].includes((options.method ?? 'GET').toUpperCase()) || !url.startsWith('/') || url.startsWith('//')) return 'no-store';
  const parsed = new URL(url, 'http://cache.invalid');
  if (parsed.origin !== 'http://cache.invalid' || !marketPaths.has(parsed.pathname) || parsed.searchParams.get('retry') === '1') return 'no-store';
  return options.cache ?? 'default';
}
