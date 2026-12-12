import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

const root = process.cwd();
const roots = ['src', 'public', 'scripts', 'supabase', 'package.json', 'package-lock.json'];
const ignored = new Set(['node_modules', '.next', '.git', 'data', 'build', 'release']);
const forbidden = [
  { label: 'PineTS runtime', expression: /pinets/i },
  { label: 'LuxAlgo/Vela integration', expression: /luxalgo|vela\.luxalgo/i },
  { label: 'production FirstChartView domain', expression: /https?:\/\/(www\.)?firstchartview\.com/i },
  { label: 'possible Google API key', expression: /AIza[0-9A-Za-z_-]{20,}/ },
  { label: 'possible Supabase personal token', expression: /sbp_[A-Za-z0-9]{20,}/ },
  { label: 'captured LuxAlgo auth header', expression: /x-auth-luxalgo/i },
  { label: 'legacy private-project branding', expression: /tradescope/i },
];
const restrictedPaths = [
  /^src\/app\/api\/brokers\//,
  /^src\/app\/api\/exchange-accounts\//,
  /^src\/app\/api\/chart-trades\//,
  /^src\/(components\/(broker-dialog|us-symbol-results)|lib\/(alpaca-data|broker-|broker-hooks|us-market|us-stream-client)|server\/(alpaca-|broker-|broker-vault|exchange-accounts|us-market-data|deployment-storage))/,
  /^scripts\/(broker-|us-market-|create-hostinger|create-vercel)/,
];

async function files(path) {
  const entry = await readdir(path, { withFileTypes: true });
  const output = [];
  for (const item of entry) {
    if (ignored.has(item.name)) continue;
    const full = join(path, item.name);
    if (item.isDirectory()) output.push(...await files(full));
    else if (item.isFile()) output.push(full);
  }
  return output;
}

const candidates = [];
for (const item of roots) {
  const path = join(root, item);
  try {
    const entries = (await readdir(path, { withFileTypes: true }));
    candidates.push(...await files(path));
    void entries;
  } catch {
    try { await readFile(path); candidates.push(path); } catch {}
  }
}

const failures = [];
for (const file of candidates) {
  const location = relative(root, file);
  if (location === 'scripts/check-open-source-release.mjs') continue;
  if (location.startsWith('public/vendor/')) continue;
  if (restrictedPaths.some(pattern => pattern.test(location))) {
    failures.push(`${location}: private-product route or credential integration`);
    continue;
  }
  const body = await readFile(file, 'utf8').catch(() => null);
  if (body === null) continue;
  for (const rule of forbidden) {
    if (rule.expression.test(body)) failures.push(`${location}: ${rule.label}`);
  }
}

if (failures.length) {
  console.error('Open-source release audit failed. Remove or replace these restricted items before publishing:\n');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log('Open-source release audit passed.');
}
