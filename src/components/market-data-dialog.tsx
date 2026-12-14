'use client';
import { instrument, supportsLiveData } from '@/lib/instruments';
import type { FeedMode } from '@/lib/types';
import type { StreamStatus } from '@/lib/market-stream';
import { Modal } from './modal';
import { HistoryControls } from './history-controls';
import type { UseMarket } from '@/lib/market-hooks';
import type { Interval } from '@/lib/types';
import { intervalDescription, isSecondsInterval } from '@/lib/timeframes';
import { PROVIDERS } from '@/lib/markets';
export function MarketDataDialog({ symbol, interval, market, mode, status, error, onClose, onSymbolSearch, onForexSearch, onSelectSource }: {
  interval: Interval; market: UseMarket;
  symbol: string; mode: FeedMode; status: StreamStatus; error: string | null;
  onClose: () => void; onSymbolSearch?: () => void; onForexSearch?: () => void; onSelectSource?: (symbol: string) => void;
}) {
  const item = instrument(symbol), supported = supportsLiveData(symbol);
  const providerName = item.market ? PROVIDERS.find(entry => entry.id === item.market?.provider)?.name : undefined;
  const provider = providerName ?? item.exchange ?? (item.deltaSymbol ? 'Delta Exchange India' : 'Kraken');
  const seconds = isSecondsInterval(interval, item.market?.provider);
  return <Modal title="Market data information" onClose={onClose}><div className="form-body">
    <p><strong>Data source</strong> · {provider}</p>
    <p>{supported ? provider + ' supplies this market’s history and price updates. Streaming availability depends on this provider and market.' : 'Choose a market with a connected live data feed.'}</p>
    {market.data?.marketState && <p>{market.data.marketState.open ? 'US regular session is open.' : 'US regular session is closed.'} This feed covers {market.data.marketState.feed==='Cboe EDGX'?'Cboe EDGX':'IEX'} venue trading. Volume represents this venue rather than consolidated US exchange volume.</p>}
    {market.data?.aggregation && <p>{intervalDescription(market.data.aggregation.interval, seconds)} bars are aggregated from {intervalDescription(market.data.aggregation.sourceInterval, seconds)} candles on this provider.</p>}
    {mode === 'live' && <p className="market-connection-state"><span className={'status-dot ' + (status === 'live' || status === 'live-quotes' ? 'green' : 'orange')} />{provider} · {status === 'live' ? 'Streaming live' : status === 'live-quotes' ? 'Quotes streaming · candles loading or refreshing' : status === 'polling' ? 'History and quotes refresh every 15 seconds' : status === 'connecting' ? 'Waiting for market data' : status}</p>}
    {mode === 'live' && <p className="muted">Watchlist quotes remain subscribed when you change charts. REST loads history and reconciles missed updates; chart candle subscriptions change without replacing the watchlist feed.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {mode === 'live' && supported && <HistoryControls symbol={symbol} interval={interval} candles={market.data?.candles ?? []} info={market.data?.history} loading={market.historyLoading} error={market.historyError} onOlder={market.loadOlder} />}
    {onSelectSource && <div className="modal-actions" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
      <button className="primary-button" disabled={item.market?.provider === 'oanda'} onClick={() => { onSelectSource('oanda:EUR/USD'); onClose(); }}>Oanda Live Forex (EUR/USD)</button>
      <button className="secondary-button" disabled={item.market?.provider === 'backtest'} onClick={() => { onSelectSource('backtest:EUR/USD'); onClose(); }}>Backtest Archive (EUR/USD)</button>
      {onForexSearch && <button className="secondary-button" onClick={onForexSearch}>Browse all Forex pairs</button>}
    </div>}
    {onSymbolSearch && <button className="secondary-button" onClick={onSymbolSearch}>Choose exchange listing</button>}
    <button className="secondary-button" onClick={onClose}>Done</button>
  </div></Modal>;
}
