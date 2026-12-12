import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { browserDataHeaders, DATA_CACHE_SECONDS } from '../src/lib/data-cache';

// Use a separate HTTP fixture: Playwright interception disables browser cache.
// This check does not read or write the live application's databases.
const bundle = await build({
  stdin: { contents: 'import { requestJson } from "./src/lib/hooks"; window.cacheRequest = requestJson;', resolveDir: process.cwd(), sourcefile: 'cache-verification.ts' },
  bundle: true, platform: 'browser', format: 'iife', write: false,
});
const hits = new Map<string, number>();
const server = createServer((request, response) => {
  const path = request.url ?? '/';
  if (path === '/cache-verification.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    response.end(bundle.outputFiles[0].text); return;
  }
  if (!path.startsWith('/api/')) {
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.end('<!doctype html><title>Browser cache verification</title><script src="/cache-verification.js"></script>'); return;
  }
  const sequence = (hits.get(path) ?? 0) + 1; hits.set(path, sequence);
  const error = path.includes('case=error');
  // The client must bypass even an accidentally cacheable account response.
  response.writeHead(error ? 503 : 200, { 'Content-Type': 'application/json', ...browserDataHeaders(error ? 0 : DATA_CACHE_SECONDS.market) });
  response.end(JSON.stringify(error ? { error: 'Verification outage' } : { sequence }));
});
await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const address = server.address();
if (!address || typeof address === 'string') throw new Error('No verification server address.');
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + address.port);
  const request = (url: string, options?: RequestInit) => page.evaluate(async ({ url, options }) => {
    const api = window as unknown as { cacheRequest: (url: string, options?: RequestInit) => Promise<{ sequence: number }> };
    return api.cacheRequest(url, options);
  }, { url, options });
  const market = '/api/market?symbol=BTCUSD.P&interval=15';
  assert.equal((await request(market)).sequence, 1);
  assert.equal((await request(market)).sequence, 1);
  assert.equal(hits.get(market), 1, 'Repeat market requests must use browser cache.');
  await page.reload();
  assert.equal((await request(market)).sequence, 1, 'Cache must survive a page reload.');
  assert.equal((await request(market, { cache: 'reload' })).sequence, 2);
  assert.equal((await request(market)).sequence, 2, 'Refresh must replace the old cache entry.');
  await request('/api/market?symbol=bybit:BTC/USDT&interval=15');
  await request('/api/market?symbol=BTCUSD.P&interval=60');
  assert.equal(hits.get('/api/market?symbol=bybit:BTC/USDT&interval=15'), 1);
  assert.equal(hits.get('/api/market?symbol=BTCUSD.P&interval=60'), 1);
  for (const path of ['/api/workspace', '/api/auth/session', '/api/history']) {
    const options: RequestInit = path === '/api/history' ? { method: 'POST', cache: 'force-cache' } : { cache: 'force-cache' };
    await request(path, options); await request(path, options);
    assert.equal(hits.get(path), 2, 'Account responses and mutations must not be cached.');
  }
  const retry = '/api/symbols?provider=bybit&retry=1';
  await request(retry); await request(retry); assert.equal(hits.get(retry), 2);
  const unavailable = '/api/market?case=error';
  for (let i = 0; i < 2; i++) await assert.rejects(request(unavailable), /Verification outage/);
  assert.equal(hits.get(unavailable), 2, 'Errors must not be cached.');
  await new Promise(resolve => setTimeout(resolve, (DATA_CACHE_SECONDS.market + 1) * 1000));
  assert.equal((await request(market)).sequence, 3, 'Expired market data must be fetched again.');
  console.log('Chromium cache verified: reuse, reload persistence, refresh replacement, expiry, market isolation, uncached accounts/mutations/retries/errors.');
} finally {
  await browser?.close();
  await new Promise<void>(resolve => server.close(() => resolve()));
}
