'use client';
import { useEffect, useRef, useState } from 'react';
import { History, Download, Square } from 'lucide-react';
import type { HistoryInfo, HistoryPage } from '@/lib/history';
import type { Candle, Interval } from '@/lib/types';
export function HistoryControls({ symbol, interval, candles, loading, error, onOlder }: { symbol: string; interval: Interval; candles: Candle[]; info?: HistoryInfo; loading: boolean; error: string | null; onOlder: (before?: number) => Promise<HistoryPage | null> }) {
  const [days, setDays] = useState('30'), [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const cancel = useRef(false), generation = useRef(0);
  useEffect(() => {
    generation.current++; setMessage(null); setRunning(false);
    return () => { generation.current++; };
  }, [symbol, interval]);
  async function download() {
    const requestGeneration = generation.current;
    const active = () => generation.current === requestGeneration;
    cancel.current = false; setRunning(true); setMessage('Pulling older candles…');
    const target = Math.floor(Date.now() / 1000) - Number(days) * 86400;
    let cursor = candles[0]?.time ?? Math.floor(Date.now() / 1000), empty = 0, pages = 0, fetched = 0;
    try {
      while (cursor > target && !cancel.current && active() && pages < 200) {
        const page = await onOlder(cursor);
        if (!active()) return;
        if (!page) { setMessage('History request stopped. Check the message below and try again.'); return; }
        pages++; fetched += page.candles.length;
        setMessage(fetched.toLocaleString() + ' candles fetched · loading toward ' + new Date(target * 1000).toLocaleDateString());
        if (page.limitReason) { setMessage(page.limitReason); return; }
        empty = page.candles.length ? 0 : empty + 1;
        if (empty >= 3) { setMessage('No candles returned in three older windows. The exchange may have gaps or limited history.'); return; }
        if (page.nextBefore >= cursor) throw new Error('Provider history did not advance.');
        cursor = page.nextBefore;
      }
      if (active()) setMessage(cancel.current ? 'Stopped. Fetched candles remain on the chart.' : pages >= 200 && cursor > target ? 'Batch loaded. Run Pull history again to continue farther back.' : 'Available history for the requested period is loaded.');
    } catch (cause) { if (active()) setMessage(cause instanceof Error ? cause.message : 'History download failed.'); }
    finally { if (active()) setRunning(false); }
  }
  const date = (time: number | undefined) => time ? new Date(time * 1000).toLocaleString() : '—';
  return <section className="history-controls" aria-label="Historical data">
    <h3><History size={17} /> Historical data</h3>
    <p>{candles.length.toLocaleString()} candles loaded on chart</p>
    <dl><div><dt>Earliest loaded</dt><dd>{date(candles[0]?.time)}</dd></div><div><dt>Latest loaded</dt><dd>{date(candles.at(-1)?.time)}</dd></div></dl>
    <div className="history-actions"><label>History period<select aria-label="History period" disabled={running} value={days} onChange={event => setDays(event.target.value)}><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option></select></label>
      {running ? <button className="secondary-button" onClick={() => { cancel.current = true; }}><Square size={14} /> Stop download</button> : <button className="secondary-button" disabled={loading || !candles.length} onClick={() => void download()}><Download size={15} /> Pull history</button>}
    </div>
    <button className="text-button" disabled={running || loading || !candles.length} onClick={() => void onOlder()}>Load older candles</button>
    <p className="muted small">History is fetched directly from the exchange and cached in your browser. Scrolling left loads older candles; replay uses the loaded data. Available history depends on the exchange.</p>
    {(message || loading) && <p role="status">{loading && !running ? 'Loading older candles…' : message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
