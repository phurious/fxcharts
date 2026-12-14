import type { Interval, Workspace } from './types';
import { DEFAULT_VHATKAR } from './vhatkar';
import { OANDA_PAIRS } from './forex-pairs';
import { DEFAULT_PROVIDER, parseMarketKey, marketDisplay, providerName, optionContractLabel, type MarketRef } from './markets';
export type MarketInstrument = { symbol: string; name: string; short: string; pair: string | null; deltaSymbol?: string; color: string; base: number; section?: 'STOCKS' | 'FUTURES'; display?: string; badge?: string; exchange?: string; precision?: number; chartName?: string; venueCode?: string; kind?: string; market?: MarketRef; quoteCurrency?: string };

export const INSTRUMENTS: readonly MarketInstrument[] = [
  { symbol: 'BTCUSD', name: 'Bitcoin', short: 'BTC', pair: 'XBTUSD', color: '#f7931a', base: 94280 },
  { symbol: 'ETHUSD', name: 'Ethereum', short: 'ETH', pair: 'ETHUSD', color: '#627eea', base: 3218.5 },
  { symbol: 'SOLUSD', name: 'Solana', short: 'SOL', pair: 'SOLUSD', color: '#8568ed', base: 142.86 },
  { symbol: 'XRPUSD', name: 'XRP', short: 'XRP', pair: 'XRPUSD', color: '#23292f', base: 2.284 },
  { symbol: 'ADAUSD', name: 'Cardano', short: 'ADA', pair: 'ADAUSD', color: '#3468cc', base: 0.7124 },
  { symbol: 'DOGEUSD', name: 'Dogecoin', short: 'DOGE', pair: 'XDGUSD', color: '#ba9f33', base: 0.1842 },
  { symbol: 'AVAXUSD', name: 'Avalanche', short: 'AVAX', pair: 'AVAXUSD', color: '#e84142', base: 27.45 },
  { symbol: 'LINKUSD', name: 'Chainlink', short: 'LINK', pair: 'LINKUSD', color: '#2a5ada', base: 16.82 },
  { symbol: 'XAUUSD', name: 'Gold Spot', short: 'XAU', pair: null, color: '#c7a12d', base: 3520.135, exchange: 'ICE', badge: 'gold', precision: 3 },
  { symbol: 'XAUTUSD.P', name: 'Tether Gold Token perpetual future', chartName: 'Tether Gold Token perpetual future quoted in USD', short: 'XAUT', pair: null, deltaSymbol: 'XAUTUSD', color: '#dda74e', base: 3663.77, exchange: 'Delta Exchange India', venueCode: 'DELTAIN', kind: 'Swap · Crypto', badge: '₮', precision: 2 },
  { symbol: 'BTCUSD.P', name: 'Bitcoin Perpetual futures', chartName: 'Bitcoin Perpetual futures, quoted, settled & margined in US Dollar', short: 'BTC', pair: null, deltaSymbol: 'BTCUSD', color: '#f7931a', base: 60971, exchange: 'Delta Exchange India', venueCode: 'DELTAIN', kind: 'Swap · Crypto', badge: '₿', precision: 1 },
  { symbol: 'NIFTY50', name: 'Nifty 50', short: 'NIFT', display: 'NIFT', badge: '50', pair: null, color: '#242373', base: 25800.6, precision: 2 },
  { symbol: 'BANKNIFTY', name: 'Nifty Bank', short: 'BANK', display: 'BAN', badge: 'bank', pair: null, color: '#26236d', base: 64635.2, precision: 2 },
  { symbol: 'SENSEX', name: 'S&P BSE Sensex', short: 'SEN', badge: 'SE', pair: null, color: '#387bbd', base: 83919.71, precision: 2 },
  { symbol: 'CNXFIN', name: 'Nifty Financial Services', short: 'CNX', badge: 'bank', pair: null, color: '#29246f', base: 31322.65, precision: 2 },
  { symbol: 'SPX', name: 'S&P 500', short: 'SPX', badge: '500', pair: null, color: '#d52532', base: 7009.93, precision: 2 },
  { symbol: 'RELIANCE', name: 'Reliance Industries', short: 'REL', display: 'RELI', badge: 'R', pair: null, color: '#24271e', base: 1377.5, section: 'STOCKS', precision: 1 },
  { symbol: 'AXISBANK', name: 'Axis Bank', short: 'AXIS', badge: 'A', pair: null, color: '#a62d5b', base: 1446, section: 'STOCKS', precision: 1 },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', short: 'HDF', badge: 'bank', pair: null, color: '#2666b0', base: 846, section: 'STOCKS', precision: 2 },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', short: 'ICIC', badge: 'i', pair: null, color: '#d76b2f', base: 1640, section: 'STOCKS', precision: 1 },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance', short: 'BAJ', badge: 'B', pair: null, color: '#2065a6', base: 1122, section: 'STOCKS', precision: 1 },
  { symbol: 'NIFTY_FUT', name: 'Nifty 50 Futures', short: 'NIFT', badge: '50', pair: null, color: '#242373', base: 25775.3, section: 'FUTURES', precision: 1 },
  { symbol: 'BANK_FUT', name: 'Nifty Bank Futures', short: 'BAN', badge: 'bank', pair: null, color: '#26236d', base: 64556.6, section: 'FUTURES', precision: 1 },
  { symbol: 'RELIANCE_FUT', name: 'Reliance Futures', short: 'REL', badge: 'R', pair: null, color: '#24271e', base: 1373.1, section: 'FUTURES', precision: 2 },
];
export const LIVE_INSTRUMENTS = INSTRUMENTS.filter((i): i is MarketInstrument & { pair: string } => i.pair !== null);
export const DELTA_INSTRUMENTS = INSTRUMENTS.filter((i): i is MarketInstrument & { deltaSymbol: string } => !!i.deltaSymbol);
export function supportsLiveData(symbol: string) {
  const item = instrument(symbol);
  return !!(item.pair || item.deltaSymbol || item.market);
}
export const ALL_SYMBOLS = INSTRUMENTS.map(i => i.symbol);
export { INTERVALS } from './timeframes';
export const INDICATOR_INFO = {
  SMA: { name: 'Simple Moving Average', detail: '20-period average of closing prices', color: '#e5a529' },
  EMA: { name: 'Exponential Moving Average', detail: '50-period exponentially weighted average', color: '#2962ff' },
  BB: { name: 'Bollinger Bands', detail: '20-period average ± 2 standard deviations', color: '#8b5cf6' },
  RSI: { name: 'Relative Strength Index', detail: '14-period Wilder momentum oscillator', color: '#8b5cf6' },
  MACD: { name: 'MACD', detail: '12 / 26-period EMA, 9-period signal', color: '#2962ff' },
  VHATKAR: { name: 'Day trading volume based levels by Vhatkar', detail: 'S/R Vhatkar 4.0 · volume-strength levels, entry, targets and ATR stop · native overlay', color: '#131722' },
} as const;
const marketDetails = new Map<string, MarketRef>();
export function registerMarket(market: MarketRef) {
  const parsed = parseMarketKey(market.key);
  if (!parsed) return;
  const isForexAdapter = parsed.provider === 'oanda' || parsed.provider === 'backtest';
  const previous = marketDetails.get(market.key);
  const canonicalPrecision = isForexAdapter
    ? (parsed.pricePrecision ?? market.pricePrecision ?? previous?.pricePrecision)
    : (market.pricePrecision ?? previous?.pricePrecision ?? parsed.pricePrecision);
  const merged: MarketRef = previous
    ? {
        ...previous,
        ...market,
        pricePrecision: canonicalPrecision,
        name: market.name ?? previous.name,
        assetClass: market.assetClass ?? previous.assetClass,
        assetKind: market.assetKind ?? previous.assetKind,
      }
    : { ...market, pricePrecision: canonicalPrecision };
  marketDetails.set(market.key, merged);
  if (typeof window !== 'undefined' && JSON.stringify(previous) !== JSON.stringify(merged)) {
    window.dispatchEvent(new CustomEvent('firstchartview-market-metadata', { detail: { symbol: market.key } }));
  }
}
export function isSupportedSymbol(symbol: string) { return INSTRUMENTS.some(item => item.symbol === symbol) || !!parseMarketKey(symbol); }
export function instrument(symbol: string): MarketInstrument {
  const value = INSTRUMENTS.find(item => item.symbol === symbol);
  const parsed = parseMarketKey(symbol);
  if (parsed) {
    const cached = marketDetails.get(symbol);
    const isForexAdapter = parsed.provider === 'oanda' || parsed.provider === 'backtest';
    const pricePrecision = isForexAdapter
      ? (parsed.pricePrecision ?? cached?.pricePrecision)
      : (cached?.pricePrecision ?? parsed.pricePrecision);
    const market: MarketRef = cached ? { ...parsed, ...cached, pricePrecision } : parsed;
    const asset = INSTRUMENTS.find(item => item.short === market.base);
    const oandaName = market.provider === 'oanda' ? OANDA_PAIRS[market.base + '/' + market.quote] : undefined;
    const name = market.name ?? (oandaName ? oandaName + ' · Oanda forex' : undefined) ?? asset?.name.replace(/ perpetual.*$/i, '') ?? market.base;
    const forex = market.provider === 'oanda' || market.provider === 'backtest';
    const kind=market.type==='option'?(market.optionType==='move'?'MOVE':market.optionType==='put'?'Put':'Call')+' option':market.assetClass==='rwa'?'Tokenized stock/ETF · '+(market.type==='swap'?'Perpetual':'Spot'):market.assetClass==='commodity'?forex?'Spot · Commodity':'Tokenized commodity · '+(market.type==='swap'?'Perpetual':'Spot'):market.type === 'spot' ? forex ? 'Spot · Forex' : 'Spot · Crypto' : market.type === 'swap' ? forex ? 'Perpetual · Forex' : 'Perpetual · Crypto' : forex ? 'Futures · Forex' : 'Futures · Crypto';
    // Forex names already spell out the pair ("Euro / U.S. Dollar"); appending
    // the quote currency would duplicate it.
    const chartName = market.type==='option'?name+' · '+optionContractLabel(market):forex?name:name + ' / ' + market.quote + (market.type === 'spot' ? '' : market.type === 'swap' ? ' perpetual' : ' future');
    return { symbol, name, short: market.base, pair: null, color: asset?.color ?? '#586474', base: 0, display: marketDisplay(market), exchange: providerName(market.provider), venueCode: market.provider.toUpperCase(), kind, market, quoteCurrency: market.quote, precision: market.pricePrecision, chartName };
  }
  if (!value) throw new Error('Unsupported symbol');
  return value;
}
export function formatPrice(value: number) {
  const magnitude = Math.abs(value);
  const precision = magnitude > 0 && magnitude < 1 ? 4 : magnitude > 0 && magnitude < 10 ? 3 : 2;
  return value.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
}
export function compact(value: number) {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
}
export function formatCompactVolume(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)} B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)} M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(2)} K`;
  return Math.round(value).toLocaleString('en-US');
}
export function instrumentPrecision(symbol: string, value?: number): number {
  const item = instrument(symbol);
  if (typeof item.precision === 'number' && Number.isInteger(item.precision) && item.precision >= 0) {
    return item.precision;
  }
  const mag = value !== undefined ? Math.abs(value) : 0;
  return symbol === 'BTCUSD' ? 1 : symbol === 'XRPUSD' ? 3 : symbol === 'ADAUSD' || symbol === 'DOGEUSD' ? 4 : mag > 0 && mag < 1 ? 4 : 2;
}
export function instrumentMinMove(symbol: string): number {
  const precision = instrumentPrecision(symbol);
  return precision <= 0 ? 1 : Number((10 ** -precision).toFixed(Math.min(12, precision)));
}
export function formatInstrumentPrice(symbol: string, value: number) {
  const precision = instrumentPrecision(symbol, value);
  return value.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
}
export function formatSignedInstrumentDelta(symbol: string, delta: number) {
  const precision = instrumentPrecision(symbol, delta);
  const absFormatted = Math.abs(delta).toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
  if (delta > 0) return `+${absFormatted}`;
  if (delta < 0) return `−${absFormatted}`;
  return absFormatted;
}
export function formatTradingViewPriceParts(symbol: string, value: number): { main: string; pipette: string | null } {
  const item = instrument(symbol);
  const precision = instrumentPrecision(symbol, value);
  const formatted = value.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
  const provider = item.market?.provider;
  const hasPipette = (provider === 'oanda' || provider === 'backtest') && (precision === 5 || precision === 3) && formatted.includes('.');
  if (hasPipette && formatted.length >= 2) {
    return { main: formatted.slice(0, -1), pipette: formatted.slice(-1) };
  }
  return { main: formatted, pipette: null };
}
export function formatPipSpread(symbol: string, bid: number, ask: number): string {
  const item = instrument(symbol);
  const raw = Math.max(0, ask - bid);
  const isAdapter = item.market?.provider === 'oanda' || item.market?.provider === 'backtest';
  if (symbol === 'XAUUSD' || (isAdapter && (item.precision === 3 || item.market?.quote === 'JPY'))) {
    return (raw * 100).toFixed(1);
  }
  if (isAdapter && item.precision === 5) {
    return (raw * 10000).toFixed(1);
  }
  if (isAdapter && item.precision === 4) {
    return (raw * 1000).toFixed(1);
  }
  return formatInstrumentPrice(symbol, raw);
}
export function isForexMarketOpen(nowMs = Date.now()): boolean {
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0 = Sun, 5 = Fri, 6 = Sat
  const hour = d.getUTCHours();
  if (day === 6) return false;
  if (day === 0 && hour < 21) return false;
  if (day === 5 && hour >= 22) return false;
  return true;
}
export const DEFAULT_LIVE_SYMBOL = DEFAULT_PROVIDER + ':BTC/USDT';
export const DEFAULT_WORKSPACE: Workspace = {
  symbol: DEFAULT_LIVE_SYMBOL, interval: '15', mode: 'live', chartType: 'candles',
  indicators: ['EMA', 'VHATKAR'], watchlist: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'].map(pair => DEFAULT_PROVIDER + ':' + pair),
  drawings: [], showVolume: true, showGrid: true, notes: '',
  vhatkar: { ...DEFAULT_VHATKAR },
  paper: { cash: 100000, holdings: {}, orders: [] },
};
