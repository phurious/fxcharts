import { adapterPricePrecision, ENABLED_PROVIDERS, marketDisplay, marketExpired, parseMarketKey, providerIntervals, providerName, type MarketRef } from './markets';
import { OANDA_PAIRS } from './forex-pairs';
import type { Interval } from './types';
import type { CatalogSnapshot, PackedCatalog } from './catalog-types';
const INTERVALS: Interval[] = ['1', '5', '15', '60', '240', '1440'];
export type ProviderCatalog = { updated: number; markets: MarketRef[] };
export type SymbolCatalog = Record<string, ProviderCatalog>;
export type SymbolGroup = { id: string; markets: MarketRef[] };
export function groupMarketResults(markets: MarketRef[]): SymbolGroup[] {
  const groups = new Map<string, SymbolGroup>();
  for (const market of markets) {
    const id = market.type==='option' || Object.hasOwn(ADAPTER_PROVIDERS, market.provider) ? market.key : [market.provider, market.base, market.type].join('|');
    const group = groups.get(id);
    if (group) group.markets.push(market); else groups.set(id, { id, markets: [market] });
  }
  return [...groups.values()];
}
const PRIORITY = ['oanda', 'backtest', 'binance', 'bybit', 'okx', 'kraken', 'coinbase', 'binanceusdm', 'bitget', 'delta-india'];
const BASES = ['EUR', 'GBP', 'USD', 'XAU', 'XAG', 'BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'ADA', 'XAUT'];
const NAMES: Record<string, string> = { EUR: 'EURO FOREX', GBP: 'BRITISH POUND FOREX', USD: 'US DOLLAR FOREX', AUD: 'AUSTRALIAN DOLLAR FOREX', NZD: 'NEW ZEALAND DOLLAR FOREX', XAU: 'GOLD', XAG: 'SILVER', BTC: 'BITCOIN', ETH: 'ETHEREUM', SOL: 'SOLANA', XRP: 'RIPPLE', DOGE: 'DOGECOIN', ADA: 'CARDANO', XAUT: 'TETHER GOLD', AVAX: 'AVALANCHE', LINK: 'CHAINLINK', DOT: 'POLKADOT', LTC: 'LITECOIN', BCH: 'BITCOIN CASH', BNB: 'BINANCE COIN', UNI: 'UNISWAP', SHIB: 'SHIBA INU', TRX: 'TRON', XLM: 'STELLAR', ATOM: 'COSMOS' };
const ADAPTER_PROVIDERS: Record<string, true> = { oanda: true, backtest: true };

export function adapterCatalogs(now = Date.now()): SymbolCatalog {
  const oandaIntervals = providerIntervals('oanda');
  const oandaMarkets: MarketRef[] = Object.entries(OANDA_PAIRS).map(([pair, label]) => {
    const [base, quote] = pair.split('/');
    const commodity = base === 'XAU' || base === 'XAG';
    const pricePrecision = adapterPricePrecision('oanda', base, quote) ?? 5;
    return {
      key: 'oanda:' + pair,
      provider: 'oanda',
      exchangeSymbol: pair,
      base,
      quote,
      type: 'spot',
      pricePrecision,
      intervals: oandaIntervals,
      name: label + ' · Oanda forex',
      ...(commodity ? { assetClass: 'commodity' as const, assetKind: 'metal' as const } : {}),
    };
  });
  const backtestMarket: MarketRef = {
    key: 'backtest:EUR/USD',
    provider: 'backtest',
    exchangeSymbol: 'EUR/USD',
    base: 'EUR',
    quote: 'USD',
    type: 'spot',
    pricePrecision: 5,
    intervals: providerIntervals('backtest'),
    name: 'Euro / U.S. Dollar · Backtest archive',
  };
  return {
    oanda: { updated: now, markets: oandaMarkets },
    backtest: { updated: now, markets: [backtestMarket] },
  };
}
export function decodeCatalog(provider: string, packed: PackedCatalog): ProviderCatalog {
  if (!ENABLED_PROVIDERS.some(item => item.id === provider) || !Number.isFinite(packed?.updated) || !Array.isArray(packed.rows)) throw new Error('Invalid exchange catalogue.');
  const seen = new Set<string>();
  const markets = packed.rows.flatMap(row => {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || !Number.isInteger(row[2]) || row[2] < 1 || row[2] > 63) return [];
    const market = parseMarketKey(provider + ':' + row[0]);
    if (!market || seen.has(market.key)) return [];
    seen.add(market.key);
    const raw=row[3],metadata:Record<string,unknown>={};
    if(raw&&typeof raw==='object'&&!Array.isArray(raw)){
      for(const key of ['name','nativeId'] as const)if(typeof raw[key]==='string'&&String(raw[key]).length<=300)metadata[key]=raw[key];
      if(['equity','index','rwa','commodity'].includes(raw.assetClass??''))metadata.assetClass=raw.assetClass;
      if(['stock','etf','index','stock-token','etf-token','metal','energy'].includes(raw.assetKind??''))metadata.assetKind=raw.assetKind;
      for(const key of ['expiry','contractSize','settlementPrice'] as const)if(typeof raw[key]==='number'&&Number.isFinite(raw[key])&&Number(raw[key])>=0)metadata[key]=raw[key];
      if(typeof raw.active==='boolean')metadata.active=raw.active;
    }
    return [{ ...market,...metadata, intervals: Object.hasOwn(ADAPTER_PROVIDERS, provider) ? providerIntervals(provider) : INTERVALS.filter((_, index) => row[2] & (1 << index)), ...(typeof row[1] === 'number' && Number.isInteger(row[1]) && row[1] >= 0 && row[1] <= 12 ? { pricePrecision: row[1] } : {}) } as MarketRef];
  });
  return { updated: packed.updated, markets };
}
export function packCatalog(catalog: ProviderCatalog): PackedCatalog {
  return { updated: catalog.updated, rows: catalog.markets.map(market => {
    const metadata=Object.fromEntries(['name','nativeId','assetClass','assetKind','optionType','strike','expiry','contractSize','active','settlementPrice'].filter(key=>market[key as keyof MarketRef]!==undefined).map(key=>[key,market[key as keyof MarketRef]]));
    return [market.exchangeSymbol, market.pricePrecision ?? null, INTERVALS.reduce((mask, interval, index) => mask | (market.intervals.includes(interval) ? 1 << index : 0), 0),...(Object.keys(metadata).length?[metadata]:[])] as PackedCatalog['rows'][number];
  }) };
}
export function decodeSnapshot(snapshot: CatalogSnapshot): SymbolCatalog {
  if (snapshot.version !== 1) throw new Error('Unsupported symbol catalogue version.');
  return Object.fromEntries(Object.entries(snapshot.providers).map(([provider, catalog]) => [provider, decodeCatalog(provider, catalog)]));
}
const normalize = (value: string) => value.toUpperCase().replace(/[\s/]/g, '');
const searchKeys = new WeakMap<MarketRef, { display: string; text: string }>();
export function searchLocalCatalog(catalog: SymbolCatalog, query: string, provider = 'all', type = 'all'): MarketRef[] {
  const term = normalize(query), tokens = query.trim().toUpperCase().split(/\s+/).map(normalize).filter(Boolean);
  const namedProvider = tokens.map(token => token.toLowerCase()).find(token => ENABLED_PROVIDERS.some(item => item.id === token));
  const matches: { market: MarketRef; score: number }[] = [];
  for (const [id, source] of Object.entries(catalog)) {
    if (provider !== 'all' && id !== provider || namedProvider && id !== namedProvider) continue;
    for (const market of source.markets) {
      if (marketExpired(market)||market.active===false)continue;
      if (type !== 'all' && !(type === 'derivatives' ? market.type !== 'spot' : type==='rwa'?['rwa','commodity'].includes(market.assetClass??''):type==='crypto'?!market.assetClass && !Object.hasOwn(ADAPTER_PROVIDERS, id):market.type === type)) continue;
      let keys = searchKeys.get(market);
      if (!keys) { keys = { display: normalize(marketDisplay(market)), text: normalize([marketDisplay(market), market.key,market.name??'',market.nativeId??'',market.assetKind??'', providerName(id), NAMES[market.base] ?? ''].join(' ')) }; searchKeys.set(market, keys); }
      if (tokens.some(token => !keys.text.includes(token))) continue;
      const relevance = !term ? 0 : keys.display === term || normalize(market.key) === term ? 0 : market.base === term ? 1 : normalize(NAMES[market.base] ?? '') === term ? 2 : keys.display.startsWith(term) ? 3 : 4;
      const base = BASES.indexOf(market.base), venue = PRIORITY.indexOf(id);
      matches.push({ market, score: relevance * 100000 + (base < 0 ? 100 : base) * 100 + (venue < 0 ? 50 : venue) + (market.quote === 'USDT' ? 0 : market.quote === 'USD' ? 10 : 20) + (market.type === 'spot' ? 0 : 5) });
    }
  }
  matches.sort((a, b) => a.score - b.score || (a.market.type==='option'&&b.market.type==='option'?(a.market.expiry??Infinity)-(b.market.expiry??Infinity)||(a.market.strike??0)-(b.market.strike??0):0) || a.market.key.localeCompare(b.market.key));
  return matches.map(item => item.market);
}
let initial: Promise<SymbolCatalog> | undefined;
export async function loadLocalCatalog(): Promise<SymbolCatalog> {
  if (!initial) initial = (async () => {
    const catalog: SymbolCatalog = {
      ...decodeSnapshot((await import('./catalog-snapshot')).default),
      ...adapterCatalogs(),
    };
    try {
      const db = await openCache();
      const rows = await new Promise<{ id: string; catalog: PackedCatalog }[]>((resolve, reject) => { const request = db.transaction('providers').objectStore('providers').getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      db.close();
      for (const row of rows) try { if (Object.hasOwn(ADAPTER_PROVIDERS, row.id)) continue; const saved = decodeCatalog(row.id, row.catalog); if (saved.updated > (catalog[row.id]?.updated ?? 0)) catalog[row.id] = saved; } catch { /* Ignore invalid cached providers. */ }
    } catch { /* Bundled search also works when browser storage is unavailable. */ }
    return catalog;
  })().catch(error => { initial = undefined; throw error; });
  return initial;
}
function openCache(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('firstchartview-symbol-catalog-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('providers', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Catalogue storage is busy.'));
  });
}
export async function cacheProvider(provider: string, catalog: ProviderCatalog) {
  // Retain updates across dialog openings even when persistent storage is blocked.
  const local = await loadLocalCatalog(); local[provider] = catalog;
  try { const db = await openCache(); await new Promise<void>((resolve, reject) => { const transaction = db.transaction('providers', 'readwrite'); transaction.objectStore('providers').put({ id: provider, catalog: packCatalog(catalog) }); transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); }); db.close(); } catch { /* In-memory cache remains usable. */ }
}
