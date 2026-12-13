'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { formatInstrumentPrice, instrument } from '@/lib/instruments';
import { intervalDescription, isSecondsInterval } from '@/lib/timeframes';
import type { ChartContext } from '@/lib/chart-context';
import { Modal } from './modal';

export function ChartDataDialog({ context, timezone, onClose }: { context: ChartContext; timezone: string; onClose: () => void }) {
  const [page, setPage] = useState(Math.max(0, Math.ceil(context.candles.length / 100) - 1));
  const pages = Math.max(1, Math.ceil(context.candles.length / 100));
  const rows = context.candles.slice(page * 100, (page + 1) * 100);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' });
  const fmt = (value: number) => formatInstrumentPrice(context.symbol, value);
  function download() {
    const lines = ['Time (UTC),Open,High,Low,Close,Volume', ...context.candles.map(candle => [new Date(candle.time * 1000).toISOString(), candle.open, candle.high, candle.low, candle.close, candle.volume].join(','))];
    const url = URL.createObjectURL(new Blob([lines.join(String.fromCharCode(10))], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = instrument(context.symbol).short + '-' + context.interval + '-candles.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <Modal title="Table view" wide className="chart-data-dialog" onClose={onClose}>
    <div className="chart-data-toolbar"><span>{instrument(context.symbol).short} · {intervalDescription(context.interval, isSecondsInterval(context.interval, instrument(context.symbol).market?.provider))} · {context.candles.length.toLocaleString()} loaded candles</span><button className="secondary-button" disabled={!context.candles.length} onClick={download}><Download size={15} />Export CSV</button></div>
    <div className="chart-data-scroll"><table aria-label="Chart candle data"><thead><tr>{['Time (' + timezone + ')', 'Open', 'High', 'Low', 'Close', 'Volume'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{rows.map(candle => <tr key={candle.time} data-time={candle.time}><td>{time.format(candle.time * 1000)}</td><td>{fmt(candle.open)}</td><td>{fmt(candle.high)}</td><td>{fmt(candle.low)}</td><td>{fmt(candle.close)}</td><td>{candle.volume.toLocaleString('en-US', { maximumFractionDigits: 8 })}</td></tr>)}</tbody></table>{!rows.length && <p>No candles are loaded for this chart.</p>}</div>
    <div className="chart-data-pagination"><button className="secondary-button" aria-label="Older candles" disabled={page === 0} onClick={() => setPage(value => value - 1)}><ChevronLeft size={16} /></button><span>Page {page + 1} of {pages}</span><button className="secondary-button" aria-label="Newer candles" disabled={page + 1 >= pages} onClick={() => setPage(value => value + 1)}><ChevronRight size={16} /></button></div>
  </Modal>;
}
