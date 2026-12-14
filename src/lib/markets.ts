import definitions from './providers';
import type { Interval } from './types';
import { INTERVALS, SECONDS_INTERVALS, sourceInterval } from './timeframes';
export const PROVIDERS = definitions;
export const DEFAULT_PROVIDER = 'binance';
export const ENABLED_PROVIDERS = PROVIDERS.filter(provider => provider.enabled);
export type MarketRef = { key: string; provider: string; exchangeSymbol: string; base: string; quote: string; settle?: string; type: 'spot' | 'swap' | 'future' | 'option'; pricePrecision?: number; intervals: Interval[]; nativeId?: string; assetClass?: 'equity'|'index'|'rwa'|'commodity'; assetKind?: 'stock'|'etf'|'index'|'stock-token'|'etf-token'|'metal'|'energy'; name?: string; listingExchange?: string; optionType?: 'call'|'put'|'move'; strike?: number; expiry?: number; contractSize?: number; active?: boolean; settlementPrice?: number };
export const isDeltaProvider = (id: string) => id === 'delta' || id === 'delta-india';
export const marketExpired = (market: MarketRef | null | undefined, now = Date.now()) => market?.type === 'option' && typeof market.expiry === 'number' && market.expiry <= now;

export function adapterPricePrecision(provider: string, base: string, quote: string): number | undefined {
  if (provider !== 'oanda' && provider !== 'backtest') return undefined;
  if (base === 'XAU') return 3;
  if (base === 'XAG') return 4;
  if (quote === 'JPY') return 3;
  return 5;
}

export function optionContractLabel(market: MarketRef) {
  const kind = market.optionType === 'move' ? 'MOVE' : market.optionType === 'put' ? 'PUT' : 'CALL';
  const date=market.exchangeSymbol.split('-').at(-3)??'',expiry=typeof market.expiry==='number'?new Date(market.expiry):new Date(Date.UTC(2000+Number(date.slice(0,2)),Number(date.slice(2,4))-1,Number(date.slice(4,6))));
  return market.base + ' ' + (market.strike ?? '') + ' ' + kind + ' ' + expiry.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
}
export function deltaOptionNativeSymbol(market: MarketRef) {
  if (!isDeltaProvider(market.provider) || market.type !== 'option') return null;
  const match = /:([A-Z0-9_.]+)-(\d{6})-(\d+(?:\.\d+)?)-(C|P|M)$/.exec(market.exchangeSymbol);
  if (!match) return null;
  const [, ,date,strike,kind]=match;
  return (kind === 'M' ? 'MV' : kind) + '-' + market.base + '-' + strike + '-' + date.slice(4,6) + date.slice(2,4) + date.slice(0,2);
}
export const providerIntervals = (id: string): Interval[] => {
  const frames = Object.fromEntries((PROVIDERS.find(provider => provider.id === id)?.timeframes ?? []).map(frame => [frame, true]));
  return [...SECONDS_INTERVALS, ...INTERVALS].filter(interval => sourceInterval(frames, interval.value)).map(interval => interval.value);
};
export function parseMarketKey(key: string): MarketRef | null {
  if (typeof key !== 'string' || key.length > 130) return null;
  const separator = key.indexOf(':');
  if (separator < 1) return null;
  const provider = key.slice(0, separator), exchangeSymbol = key.slice(separator + 1);
  if (!PROVIDERS.some(item => item.id === provider)) return null;
  const option = /^([A-Z0-9_.-]{1,30})\/([A-Z0-9_.-]{1,30}):([A-Z0-9_.]{1,20})-(\d{6})-(\d+(?:\.\d+)?)-(C|P|M)$/.exec(exchangeSymbol);
  if (option) {
    if (!isDeltaProvider(provider)) return null;
    const [,base,quote,settle,date,strike,kind]=option;
    const year=2000+Number(date.slice(0,2)),month=Number(date.slice(2,4)),day=Number(date.slice(4,6)),value=new Date(Date.UTC(year,month-1,day));
    if (value.getUTCFullYear()!==year||value.getUTCMonth()!==month-1||value.getUTCDate()!==day||!Number.isFinite(Number(strike))||Number(strike)<=0) return null;
    return {key,provider,exchangeSymbol,base,quote,settle,type:'option',optionType:kind==='C'?'call':kind==='P'?'put':'move',strike:Number(strike),intervals:providerIntervals(provider)};
  }
  const match = /^([A-Z0-9_.-]{1,30})\/([A-Z0-9_.-]{1,30})(?::([A-Z0-9_.-]{1,40}))?$/.exec(exchangeSymbol);
  if (!match) return null;
  const base = match[1], quote = match[2];
  const pricePrecision = adapterPricePrecision(provider, base, quote);
  const commodity = provider === 'oanda' && (base === 'XAU' || base === 'XAG');
  return {
    key,
    provider,
    exchangeSymbol,
    base,
    quote,
    ...(match[3] ? { settle: match[3].replace(/-\d{6,8}$/, '') } : {}),
    type: match[3] ? /-\d{6,8}$/.test(match[3]) ? 'future' : 'swap' : 'spot',
    ...(pricePrecision !== undefined ? { pricePrecision } : {}),
    ...(commodity ? { assetClass: 'commodity' as const, assetKind: 'metal' as const } : {}),
    intervals: providerIntervals(provider),
  };
}
export function marketDisplay(market: MarketRef) {
  if (market.type === 'option') return optionContractLabel(market);
  if (market.assetClass === 'equity'||market.assetClass==='index') return market.base;
  return market.base + market.quote + (market.type === 'swap' ? '.P' : market.type === 'future' ? '.F ' + market.exchangeSymbol.split('-').at(-1) : '');
}
export function providerName(id: string) { return PROVIDERS.find(provider => provider.id === id)?.name ?? id; }
