'use client';
import { instrument, supportsLiveData } from '@/lib/instruments';
import type { FeedMode } from '@/lib/types';
import type { StreamStatus } from '@/lib/market-stream';
import { Modal } from './modal';
import { HistoryControls } from './history-controls';
import type { useMarket } from '@/lib/hooks';
import type { Interval } from '@/lib/types';
import { intervalDescription } from '@/lib/timeframes';
export function MarketDataDialog({ symbol, interval, market, mode, status, error, onClose, onSymbolSearch }: {
  interval: Interval; market: ReturnType<typeof useMarket>;
  symbol: string; mode: FeedMode; status: StreamStatus; error: string | null;
  onClose: () => void; onSymbolSearch?: () => void;
}) {
  const item = instrument(symbol), supported = supportsLiveData(symbol);
  const provider = item.exchange ?? (item.deltaSymbol ? 'Delta Exchange India' : 'Kraken');
  return <Modal title="Market data information" onClose={onClose}><div className="form-body">
    <p><strong>Data source</strong> · {provider}</p>
    <p>{supported ? provider + ' supplies this market’s history and price updates. Streaming availability depends on this exchange and market.' : 'Choose a market with a connected live data feed.'}</p>
    {market.data?.marketState && <p>{market.data.marketState.open ? 'US regular session is open.' : 'US regular session is closed.'} This feed covers {market.data.marketState.feed==='Cboe EDGX'?'Cboe EDGX':'IEX'} venue trading. Volume represents this venue rather than consolidated US exchange volume.</p>}
    {market.data?.aggregation && <p>{intervalDescription(market.data.aggregation.interval)} bars are aggregated from {intervalDescription(market.data.aggregation.sourceInterval)} candles on this exchange.</p>}
    {mode === 'live' && <p className="market-connection-state"><span className={'status-dot ' + (status === 'live' || status === 'live-quotes' ? 'green' : 'orange')} />{provider} · {status === 'live' ? 'Streaming live' : status === 'live-quotes' ? 'Quotes streaming · candles loading or refreshing' : status === 'polling' ? 'History and quotes refresh every 15 seconds' : status === 'connecting' ? 'Waiting for market data' : status}</p>}
    {mode === 'live' && <p className="muted">Watchlist quotes remain subscribed when you change charts. REST loads history and reconciles missed updates; chart candle subscriptions change without replacing the watchlist feed.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {mode === 'live' && supported && <HistoryControls symbol={symbol} interval={interval} candles={market.data?.candles ?? []} info={market.data?.history} loading={market.historyLoading} error={market.historyError} onOlder={market.loadOlder} />}
    {onSymbolSearch && <button className="secondary-button" onClick={onSymbolSearch}>Choose exchange listing</button>}
    <button className="secondary-button" onClick={onClose}>Done</button>
  </div></Modal>;
}
