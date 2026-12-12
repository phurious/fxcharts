import type { MarketRef } from './markets';
export type DeltaProduct = { id?: number; symbol?: string; state?: string; trading_status?: string; contract_type?: string; contract_value?: string|number; tick_size?: string|number; strike_price?: string|number; settlement_time?: string|null; settlement_price?: string|number|null; underlying_asset?: {symbol?:string;name?:string}; quoting_asset?: {symbol?:string}; settling_asset?: {symbol?:string}; short_description?:string; description?:string; product_specs?:{tags?:string[]}; ui_config?:{tags?:string[]} };
const number = (value:unknown) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined;
export function deltaProductMetadata(product:DeltaProduct = {}):Partial<MarketRef> {
  const name=product.underlying_asset?.name??product.short_description, tags=[...(product.product_specs?.tags??[]),...(product.ui_config?.tags??[])];
  const expiry=product.settlement_time?Date.parse(product.settlement_time):NaN,strike=number(product.strike_price),contractSize=number(product.contract_value),settlementPrice=number(product.settlement_price);
  const token=tags.includes('xStock')||/bStocks Token/i.test(name??''),metal=tags.includes('metal')||['XAUT','PAXG','SLVON','OIL'].includes(product.underlying_asset?.symbol??''),energy=product.underlying_asset?.symbol==='OIL';
  const etf=/ETF|Fund|Trust|Nasdaq 100|S&P 500/i.test((name??'')+' '+(product.short_description??''));
  return { ...(name?{name}:{}),...(product.symbol?{nativeId:product.symbol}:{}),active:product.state==='live'&&(product.trading_status===undefined||product.trading_status==='operational'),
    ...(token?{assetClass:'rwa' as const,assetKind:etf?'etf-token' as const:'stock-token' as const}:metal?{assetClass:'commodity' as const,assetKind:energy?'energy' as const:'metal' as const}:{}),
    ...(Number.isFinite(expiry)?{expiry}:{}),...(strike!==undefined&&strike>0?{strike}:{}),...(contractSize!==undefined&&contractSize>0?{contractSize}:{}),...(settlementPrice!==undefined&&settlementPrice>=0?{settlementPrice}:{}),
    ...(product.contract_type==='call_options'?{optionType:'call' as const}:product.contract_type==='put_options'?{optionType:'put' as const}:product.contract_type==='move_options'?{optionType:'move' as const}:{})};
}
