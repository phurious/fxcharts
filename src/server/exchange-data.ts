import ccxt, { type Dict, type Exchange, type Market, type Ticker } from 'ccxt';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ENABLED_PROVIDERS, PROVIDERS, parseMarketKey, providerName, providerIntervals, marketDisplay, marketExpired, isDeltaProvider, deltaOptionNativeSymbol, type MarketRef } from '../lib/markets';
import {deltaProductMetadata,type DeltaProduct} from '../lib/delta-products';
import type { Candle, Interval, Quote } from '../lib/types';
import { aggregateCandles, intervalMinutes, sourceInterval, timeframeCode } from '../lib/timeframes';
type Constructor = new (options: object) => Exchange;
const library = ccxt as unknown as Record<string, Constructor> & { pro: Record<string, Constructor> };
type Entry = { exchange: Exchange; ready: Promise<void>; refs: number; used: number; streaming: boolean; loadedAt:number; nextExpiry?:number; refreshing?:boolean; closeTimer?:ReturnType<typeof setTimeout> };
type Catalog = { status: 'pending' | 'ready' | 'error'; markets: MarketRef[]; error?: string; updated: number; refresh?: boolean };
type State = { entries: Map<string, Entry>; catalogs: Map<string, Catalog>; queue: string[]; running: number; quotes: Map<string, { expiry: number; quote: Quote }>; pendingQuotes: Map<string, Promise<Quote>> };
const root = globalThis as typeof globalThis & { firstchartviewExchanges?: State };
const state: State = root.firstchartviewExchanges ??= { entries: new Map(), catalogs: new Map(), queue: [], running: 0, quotes: new Map(), pendingQuotes: new Map() };
export const TIMEFRAMES: Record<string, string> = { '1': '1m', '5': '5m', '15': '15m', '60': '1h', '240': '4h', '1440': '1d' };
const PRIORITY = ['binance', 'binanceusdm', 'bybit', 'okx', 'kraken', 'coinbase', 'bitget', 'gate', 'hyperliquid', 'delta-india'];
export function createExchange(id: string): Exchange {
  if (id === 'oanda' || id === 'backtest') throw new Error('This provider is served by a dedicated adapter, not the exchange layer.');
  if (!ENABLED_PROVIDERS.some(provider => provider.id === id)) throw new Error('This provider is not configured for public chart data.');
  const actual = id === 'delta-india' ? 'delta' : id;
  const Class = library.pro[actual] ?? library[actual];
  if (!Class) throw new Error('Unknown exchange provider.');
  const exchange = new Class({ enableRateLimit: true, timeout: 10000, maxRetriesOnFailure: 0, ...(id === 'delta-india' ? { urls: { api: { public: 'https://api.india.delta.exchange', private: 'https://api.india.delta.exchange' } } } : {}) });
  // Restricted regions block api.binance.com; the data mirror serves the same
  // public market data (candles, tickers, exchangeInfo) without geo checks.
  if (id === 'binance' && process.env.FXCHARTS_BINANCE_MIRROR !== 'off') {
    exchange.urls!.api = { ...exchange.urls!.api, public: 'https://data-api.binance.vision/api/v3', webPublic: 'https://data-api.binance.vision/public/portal' } as Dict;
    exchange.urls!.www = 'https://data-api.binance.vision';
    // Futures/option market discovery calls fapi/dapi/eapi, which stay
    // geo-blocked on the mirror network; spot data is the chart source.
    (exchange.options as Dict).fetchMarkets = { types: ['spot'], loadAllOptions: false };
  }
  // Public market discovery must not request optional authenticated currency endpoints.
  exchange.has.fetchCurrencies = false;
  // Delta India rejects the 7d/2w/30d resolutions advertised by CCXT.
  // Calendar months must be aggregated from daily candles, not fixed 30-day bars.
  if (id === 'delta-india') {
    const supported = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '1d', '1w']);
    exchange.timeframes = Object.fromEntries(Object.entries(exchange.timeframes ?? {}).filter(([frame]) => supported.has(frame)));
  }
  return exchange;
}
export async function acquireExchange(id: string, streaming = false) {
  let entry = state.entries.get(id);
  if (!entry) {
    const exchange = createExchange(id);
    entry = { exchange, ready: exchange.loadMarkets().then(() => {entry!.loadedAt=Date.now();entry!.nextExpiry=Math.min(...Object.values(exchange.markets??{}).filter(m=>m.option&&m.expiry&&m.expiry>Date.now()).map(m=>m.expiry!));}), refs: 0, used: Date.now(), streaming: false,loadedAt:0 };
    state.entries.set(id, entry);
  }
  if(isDeltaProvider(id)&&entry.loadedAt&&(Date.now()-entry.loadedAt>=60000||(entry.nextExpiry??Infinity)<=Date.now())&&!entry.refreshing){entry.refreshing=true;entry.ready=entry.exchange.loadMarkets(true).then(()=>{entry!.loadedAt=Date.now();entry!.nextExpiry=Math.min(...Object.values(entry!.exchange.markets??{}).filter(m=>m.option&&m.expiry&&m.expiry>Date.now()).map(m=>m.expiry!));}).finally(()=>{entry!.refreshing=false;});}
  if(entry.closeTimer){clearTimeout(entry.closeTimer);entry.closeTimer=undefined;}
  entry.refs++; entry.used = Date.now(); entry.streaming ||= streaming;
  let released = false;
  const release = () => {
    if (released) return; released = true; entry!.refs--; entry!.used = Date.now();
    if (!entry!.refs && entry!.streaming && state.entries.get(id)===entry) {
      // Quote relay reconciliation must not tear down an exchange socket in
      // the short gap between closing one HTTP stream and opening its replacement.
      entry!.closeTimer=setTimeout(()=>{if(!entry!.refs&&state.entries.get(id)===entry){state.entries.delete(id);void entry!.exchange.close().catch(()=>{});}},5000);
      entry!.closeTimer.unref?.();
    }
    const idle = [...state.entries.entries()].filter(([, value]) => !value.refs).sort((a,b) => a[1].used - b[1].used);
    while (state.entries.size > 8 && idle.length) { const [key, value] = idle.shift()!; state.entries.delete(key);if(value.closeTimer)clearTimeout(value.closeTimer); void value.exchange.close().catch(() => {}); }
  };
  try { await entry.ready; return { exchange: entry.exchange, release }; }
  catch (error) { if (state.entries.get(id) === entry) { state.entries.delete(id); if(entry.closeTimer)clearTimeout(entry.closeTimer);void entry.exchange.close().catch(()=>{}); } release(); throw error; }
}
export function marketReference(provider: string, market: Market, exchange: Exchange,includeExpired=false): MarketRef | null {
  if (!market?.symbol || market.active === false&&!includeExpired || market.option&&!isDeltaProvider(provider) || !(market.spot || market.swap || market.future || market.option&&isDeltaProvider(provider))) return null;
  const parsed = parseMarketKey(provider + ':' + market.symbol);
  if (!parsed) return null;
  const precision = market.precision?.price;
  const decimals = typeof precision === 'number' ? exchange.precisionMode === ccxt.DECIMAL_PLACES ? precision : Math.max(0, Math.ceil(-Math.log10(precision))) : undefined;
  const ref:MarketRef={ ...parsed, type: market.option?'option':market.spot ? 'spot' : market.swap ? 'swap' : 'future', nativeId: market.id,...(isDeltaProvider(provider)?deltaProductMetadata(market.info as DeltaProduct):{}), intervals: providerIntervals(provider).filter(interval => !!sourceInterval(exchange.timeframes, interval)), ...(decimals !== undefined && Number.isFinite(decimals) ? { pricePrecision: Math.min(12, decimals) } : {}) };
  return !includeExpired&&marketExpired(ref)?null:ref;
}
export async function resolveDeltaOption(exchange:Exchange,parsed:MarketRef):Promise<Market>{
  const native=deltaOptionNativeSymbol(parsed);if(!native)throw new Error('Invalid Delta option.');
  const origin=parsed.provider==='delta-india'?'https://api.india.delta.exchange':'https://api.delta.exchange';
  const response=await fetch(origin+'/v2/products/'+encodeURIComponent(native),{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('This option contract is unavailable.');
  const body=await response.json(),product=body.result as DeltaProduct;
  if(!body.success||product?.symbol!==native||product.underlying_asset?.symbol!==parsed.base||product.quoting_asset?.symbol!==parsed.quote||!['call_options','put_options','move_options'].includes(product.contract_type??''))throw new Error('Invalid option metadata.');
  const metadata=deltaProductMetadata(product);
  const value={id:native,symbol:parsed.exchangeSymbol,base:parsed.base,quote:parsed.quote,settle:parsed.settle,baseId:parsed.base,quoteId:parsed.quote,settleId:parsed.settle,type:'option',spot:false,swap:false,future:false,option:true,contract:true,linear:parsed.settle===parsed.quote,inverse:false,active:metadata.active,expiry:metadata.expiry,expiryDatetime:product.settlement_time,strike:parsed.strike,optionType:parsed.optionType,contractSize:metadata.contractSize,precision:{price:Number(product.tick_size),amount:1},info:product} as unknown as Market;
  exchange.setMarkets([...Object.values(exchange.markets??{}),value]);return exchange.market(parsed.exchangeSymbol);
}
export async function resolveExchangeMarket(key: string,streaming=false) {
  const parsed = parseMarketKey(key);
  if (!parsed) throw new Error('Invalid exchange-specific symbol.');
  const handle = await acquireExchange(parsed.provider,streaming);
  try {
    let market:Market;
    // CCXT can synthesize an expired Delta option without throwing. That
    // placeholder hardcodes USDT and has no native product metadata. Resolve
    // absent contracts explicitly instead of trusting the synthetic identity.
    if(parsed.type==='option'&&isDeltaProvider(parsed.provider)&&!handle.exchange.markets?.[parsed.exchangeSymbol]?.info){
      market=await resolveDeltaOption(handle.exchange,parsed);
    }else market=handle.exchange.market(parsed.exchangeSymbol);
    const reference = marketReference(parsed.provider, market, handle.exchange,parsed.type==='option'&&isDeltaProvider(parsed.provider));
    if (!reference||!market) throw new Error('This market is unavailable for charting.');
    return { ...handle, market, reference };
  } catch (error) { handle.release(); throw error; }
}
async function drainCatalogs() {
  while (state.running < 3 && state.queue.length) {
    const provider = state.queue.shift()!, refresh = state.catalogs.get(provider)?.refresh; state.running++;
    void (async () => {
      const file = join(process.cwd(), 'data', 'market-catalogs', provider + '.json');
      try {
        if (!process.env.VERCEL && !refresh&&!isDeltaProvider(provider)) try { const cached = JSON.parse(await readFile(file, 'utf8')) as Catalog; if (cached.status === 'ready' && Date.now() - cached.updated < 3600000 && cached.markets.every(market => parseMarketKey(market.key)?.provider === provider)) { state.catalogs.set(provider, cached); return; } } catch { /* Cache is optional. */ }
        const handle = await acquireExchange(provider);
        try {
          if (refresh&&!isDeltaProvider(provider)) await handle.exchange.loadMarkets(true);
          if(refresh&&isDeltaProvider(provider)){
            const entry=state.entries.get(provider);
            if(entry&&!entry.refreshing&&Date.now()-entry.loadedAt>1000){entry.refreshing=true;entry.ready=entry.exchange.loadMarkets(true).then(()=>{entry.loadedAt=Date.now();entry.nextExpiry=Math.min(...Object.values(entry.exchange.markets??{}).filter(m=>m.option&&m.expiry&&m.expiry>Date.now()).map(m=>m.expiry!));}).finally(()=>{entry.refreshing=false;});await entry.ready;}
          }
          const markets = (Object.values(handle.exchange.markets ?? {}) as Market[]).flatMap(market => { const ref = marketReference(provider, market, handle.exchange); return ref && ref.intervals.length ? [ref] : []; });
          const catalog: Catalog = { status: 'ready', markets, updated: Date.now() };
          state.catalogs.set(provider, catalog);
          if (!process.env.VERCEL&&!isDeltaProvider(provider)) try { await mkdir(join(process.cwd(), 'data', 'market-catalogs'), { recursive: true }); await writeFile(file, JSON.stringify(catalog)); } catch { /* Memory catalogue still works. */ }
        } finally { handle.release(); }
      } catch (error) { state.catalogs.set(provider, { status: 'error', markets: state.catalogs.get(provider)?.markets??[], error: error instanceof Error ? error.message : 'Provider unavailable', updated: Date.now() }); }
      finally { state.running--; void drainCatalogs(); }
    })();
  }
}
export function searchExchangeMarkets(query: string, provider: string, type: string, retry = false, complete = false) {
  if (provider !== 'all' && !ENABLED_PROVIDERS.some(item => item.id === provider)) throw new Error('Provider unavailable for public charting.');
  // Adapter providers (offline archives) have no exchange catalog to load.
  const targets = (provider === 'all' ? [...ENABLED_PROVIDERS].sort((a,b) => (PRIORITY.indexOf(a.id) < 0 ? 100 : PRIORITY.indexOf(a.id)) - (PRIORITY.indexOf(b.id) < 0 ? 100 : PRIORITY.indexOf(b.id))) : ENABLED_PROVIDERS.filter(item => item.id === provider)).filter(target => target.id !== 'backtest' && target.id !== 'oanda');
  for (const target of targets) {
    const saved = state.catalogs.get(target.id);
    if (!saved || retry && saved.status !== 'pending' && Date.now() - saved.updated > 1000 || saved.status === 'ready' && (Date.now() - saved.updated > (isDeltaProvider(target.id)?60000:3600000)||isDeltaProvider(target.id)&&saved.markets.some(m=>marketExpired(m))) || saved.status==='error'&&Date.now()-saved.updated>30000) {
      state.catalogs.set(target.id, { status: 'pending', markets: saved?.markets ?? [], updated: Date.now(), refresh: retry }); state.queue.push(target.id);
    }
  }
  void drainCatalogs();
  const term = query.toUpperCase().replace(/[\s/]/g, '');
  const names: Record<string, string> = { BTC: 'BITCOIN', ETH: 'ETHEREUM', SOL: 'SOLANA', XRP: 'RIPPLE', DOGE: 'DOGECOIN', XAUT: 'TETHER GOLD' };
  const eligible=(market:MarketRef)=>market.active!==false&&!marketExpired(market);
  // The backtest archive is a fixed offline market served by its own adapter.
  const backtestMarket: MarketRef = { key: 'backtest:EUR/USD', provider: 'backtest', exchangeSymbol: 'EUR/USD', base: 'EUR', quote: 'USD', type: 'spot', intervals: providerIntervals('backtest'), name: 'Euro / U.S. Dollar · Backtest archive' };
  const backtestHit = (provider === 'backtest' || provider === 'all') && (!term || ['EUR/USD', 'EURUSD', 'EURO', backtestMarket.name ?? ''].some(value => value.toUpperCase().includes(term)));
  const backtestHits: MarketRef[] = backtestHit ? [backtestMarket] : [];
  // Oanda forex pairs are served by the polling adapter; expose the major pairs
  // directly instead of loading an exchange catalog.
  const OANDA_NAMES: Record<string, string> = { 'EUR/USD': 'Euro / U.S. Dollar', 'GBP/USD': 'British Pound / U.S. Dollar', 'USD/JPY': 'U.S. Dollar / Japanese Yen', 'USD/CHF': 'U.S. Dollar / Swiss Franc', 'AUD/USD': 'Australian Dollar / U.S. Dollar', 'USD/CAD': 'U.S. Dollar / Canadian Dollar', 'NZD/USD': 'New Zealand Dollar / U.S. Dollar', 'EUR/GBP': 'Euro / British Pound', 'EUR/JPY': 'Euro / Japanese Yen', 'GBP/JPY': 'British Pound / Japanese Yen', 'XAU/USD': 'Gold / U.S. Dollar', 'XAG/USD': 'Silver / U.S. Dollar' };
  const OANDA_PAIRS = Object.keys(OANDA_NAMES);
  const oandaHits: MarketRef[] = provider === 'oanda' || provider === 'all' ? OANDA_PAIRS.filter(pair => !term || ['EUR/USD', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD', 'EURGBP', 'EURJPY', 'GBPJPY', 'XAUUSD', 'XAGUSD', 'GOLD', 'SILVER', pair, OANDA_NAMES[pair] ?? ''].some(value => value.toUpperCase().includes(term))).map(pair => ({ key: 'oanda:' + pair, provider: 'oanda', exchangeSymbol: pair, base: pair.split('/')[0], quote: pair.split('/')[1], type: 'spot', intervals: providerIntervals('oanda'), name: OANDA_NAMES[pair] + ' · Oanda forex', assetClass: pair.startsWith('XAU') || pair.startsWith('XAG') ? 'commodity' : undefined }) as MarketRef) : [];
  const buckets = targets.map(target => (state.catalogs.get(target.id)?.markets ?? []).filter(market => eligible(market)&&(type === 'all' || type==='rwa'&&['rwa','commodity'].includes(market.assetClass??'') || market.type === type) && (!term || [marketDisplay(market), target.id + ':' + marketDisplay(market),market.name??'',market.nativeId??'', market.base, names[market.base] ?? ''].some(value => value.toUpperCase().includes(term)))).slice(0, 30));
  const markets: MarketRef[] = [];
  for (let index = 0; index < 30 && markets.length < 200; index++) for (const bucket of buckets) if (bucket[index] && markets.length < 200) markets.push(bucket[index]);
  const results = markets.length || !(backtestHits.length || oandaHits.length) ? markets : [...backtestHits, ...oandaHits, ...markets];
  return { markets: complete ? targets.flatMap(target => (state.catalogs.get(target.id)?.markets ?? []).filter(eligible)).concat(provider === 'backtest' ? [backtestMarket] : provider === 'oanda' ? oandaHits : []) : results, updatedAt: provider === 'all' ? undefined : state.catalogs.get(provider)?.updated, loading: targets.some(target => state.catalogs.get(target.id)?.status === 'pending'), loadedProviders: targets.filter(target => state.catalogs.get(target.id)?.status === 'ready').length, totalProviders: targets.length, errors: targets.flatMap(target => { const catalog = state.catalogs.get(target.id); return catalog?.error ? [{ provider: target.id, name: providerName(target.id), error: catalog.error }] : []; }) };
}
export function decodeExchangeCandles(rows: unknown,allowZero=false): Candle[] {
  if (!Array.isArray(rows)) throw new Error('Provider returned invalid candle data.');
  const candles = new Map<number, Candle>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const candle = { time: Number(row[0]) / 1000, open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) };
    if (Object.values(candle).every(Number.isFinite) && candle.time > 0 && (allowZero?Math.min(candle.open,candle.close,candle.low)>=0:candle.open>0&&candle.close>0&&candle.low>0) && candle.volume >= 0 && candle.high >= Math.max(candle.open, candle.close) && candle.low <= Math.min(candle.open, candle.close)) candles.set(candle.time, candle);
  }
  const result = [...candles.values()].sort((a,b) => a.time - b.time);
  if (!result.length) throw new Error('Provider returned no valid candles.');
  return result;
}
export function decodeExchangeQuote(key: string, ticker: Ticker): Quote {
  const price = ticker.last ?? ticker.close ?? (ticker.bid && ticker.ask ? (ticker.bid + ticker.ask) / 2 : undefined);
  const option=parseMarketKey(key)?.type==='option';
  if (price===undefined || !Number.isFinite(price) || (option?price<0:price<=0)) throw new Error('Provider returned no valid price.');
  const hasOpen = typeof ticker.open === 'number' && Number.isFinite(ticker.open) && ticker.open > 0;
  const hasChange = typeof ticker.percentage === 'number' && Number.isFinite(ticker.percentage) && ticker.percentage > -100;
  const open = hasOpen ? ticker.open! : hasChange ? price / (1 + ticker.percentage! / 100) : price;
  return { symbol: key, price, open, change: open>0?(price / open - 1) * 100:0, high: ticker.high ?? price, low: ticker.low ?? price, volume: ticker.baseVolume ?? 0, ...(ticker.bid !==undefined&&ticker.bid!==null&&ticker.bid>=0 ? { bid: ticker.bid } : {}), ...(ticker.ask !==undefined&&ticker.ask!==null&&ticker.ask>=0 ? { ask: ticker.ask } : {}), changeAvailable: open>0&&(hasOpen || hasChange), rangeAvailable: typeof ticker.high === 'number' && typeof ticker.low === 'number', volumeAvailable: typeof ticker.baseVolume === 'number' };
}
export async function getExchangeQuote(key: string): Promise<Quote> {
  const cached = state.quotes.get(key);
  if (cached && cached.expiry > Date.now()) return cached.quote;
  if (state.pendingQuotes.has(key)) return state.pendingQuotes.get(key)!;
  const task = (async () => { const handle = await resolveExchangeMarket(key); try { const quote = decodeExchangeQuote(key, await handle.exchange.fetchTicker(handle.reference.exchangeSymbol)); state.quotes.set(key, { expiry: Date.now() + 4000, quote }); return quote; } finally { handle.release(); } })();
  state.pendingQuotes.set(key, task);
  try { return await task; } finally { state.pendingQuotes.delete(key); }
}
export async function getExchangeSnapshot(key: string, interval: Interval,options:{fast?:boolean}={}) {
  const handle = await resolveExchangeMarket(key);
  try {
    const base = sourceInterval(handle.exchange.timeframes, interval);
    if (!base) throw new Error(providerName(handle.reference.provider) + ' does not support this timeframe.');
    const [candles, quote] = await Promise.all([fetchMarketCandles(handle, interval,undefined,500), options.fast?Promise.resolve(undefined):getExchangeQuote(key).catch(() => undefined)]);
    if (!candles.length&&handle.reference.type!=='option') throw new Error('Not enough complete source candles for this interval. Pull more history or select a smaller interval.');
    return { candles, quote, market: handle.reference, ...(base !== interval ? { aggregation: { sourceInterval: base, interval } } : {}) };
  } finally { handle.release(); }
}
export async function fetchMarketCandles(handle: { exchange: Exchange; reference: MarketRef }, interval: Interval, since?: number, limit = 500): Promise<Candle[]> {
  const base = sourceInterval(handle.exchange.timeframes, interval);
  if (!base) throw new Error('This exchange cannot supply candles for this interval.');
  const ratio = Math.max(1, intervalMinutes(interval) / intervalMinutes(base));
  const rows = await handle.exchange.fetchOHLCV(handle.reference.exchangeSymbol, timeframeCode(base), since === undefined ? undefined : since * 1000, Math.min(2000, Math.ceil(limit * ratio) + (base === interval ? 0 : 2)), since===undefined&&marketExpired(handle.reference)?{until:handle.reference.expiry}:{});
  const decoded = rows.length ? decodeExchangeCandles(rows,handle.reference.type==='option').filter(c=>handle.reference.type!=='option'||!handle.reference.expiry||c.time<handle.reference.expiry/1000) : [];
  const candles = aggregateCandles(decoded, interval, base);
  return since === undefined ? candles.slice(-limit) : candles.slice(0, limit);
}
