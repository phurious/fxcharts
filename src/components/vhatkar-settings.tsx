'use client';
import { useState } from 'react';
import type { VhatkarSettings as Settings } from '@/lib/types';
import { DEFAULT_VHATKAR, parseVhatkarSettings, vhatkarSession } from '@/lib/vhatkar';
import { Modal } from './modal';

export function VhatkarSettings({ value, symbol, onSave, onClose }: { value?: Settings; symbol: string; onSave: (value: Settings) => void; onClose: () => void }) {
  const [draft, setDraft] = useState({ ...(value ?? DEFAULT_VHATKAR) });
  const [lines, setLines] = useState(String(draft.targetLines));
  const [proximity, setProximity] = useState(String(draft.proximityATRMultiple));
  const [error, setError] = useState<string | null>(null);
  return <Modal title="S/R Vhatkar 4.0 settings" onClose={onClose}>
    <form className="form-body vhatkar-settings-form" onSubmit={e => {
      e.preventDefault();
      try {
        if (!lines.trim() || !proximity.trim()) throw new Error('Enter both numeric inputs');
        onSave(parseVhatkarSettings({ ...draft, targetLines: Number(lines), proximityATRMultiple: Number(proximity) })); onClose();
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invalid settings'); }
    }}>
      <label>Target Lines<input type="number" min={0} max={556} step={1} value={lines} onChange={e => setLines(e.target.value)} required /></label>
      <small className="muted">0 disables input trimming; the original CustomScript limit of 500 objects still applies. Trimming runs before new lines are created.</small>
      <label>Volume Label Proximity (ATR multiplier)<input type="number" min={1} max={50} step="any" value={proximity} onChange={e => setProximity(e.target.value)} required /></label>
      <label>Target display<select value={draft.targetDisplay ?? 'trade-zones'} onChange={e => setDraft({ ...draft, targetDisplay: e.target.value as Settings['targetDisplay'] })}><option value="trade-zones">Trade sections — Entry / T1 / T2 / T3 / SL</option><option value="last-three">Original CustomScript — latest 3 bars</option></select></label>
      <small className="muted">Trade sections extend shaded target and stop areas across consecutive bars with the same calculated levels. They are a visualization, not executed trades. The latest section includes price labels.</small>
      <label className="checkbox-row"><span>Show sideways market range</span><input type="checkbox" checked={draft.showSidewaysRange} onChange={e => setDraft({ ...draft, showSidewaysRange: e.target.checked })} /></label>
      <label className="checkbox-row"><span>Show Performance Table (source input only)</span><input type="checkbox" checked={draft.showPerformanceTable} onChange={e => setDraft({ ...draft, showPerformanceTable: e.target.checked })} /></label>
      <small className="muted">The supplied source has no performance-table or order-execution code. This input is preserved, but does not generate backtest results.</small>
      <label>Calculation session<select value={draft.session} onChange={e => setDraft({ ...draft, session: e.target.value as Settings['session'] })}><option value="auto">Auto — market preset</option><option value="utc-24h">24-hour day — UTC</option><option value="india-regular">India regular — 09:15–15:30 Asia/Kolkata</option></select></label>
      <small className="muted">Resolved: {vhatkarSession(symbol, draft.session) === 'utc-24h' ? 'UTC 24-hour' : 'India regular'}. Daily session anchoring approximates CustomScript’s 1500-minute exchange anchor. Gold/US sample exchange sessions and holidays are not configured. Display timezone does not change calculations. Targets require a complete loaded prior session; stops require ATR(100) at session start.</small>
      <p className="muted">Native overlay · © Vhatkar · <a href="https://mozilla.org/MPL/2.0/" target="_blank" rel="noreferrer">MPL 2.0</a> · <a href="/scripts/vhatkar-original.customScript" download>Original CustomScript source</a></p>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setDraft({ ...DEFAULT_VHATKAR }); setLines('60'); setProximity('5'); setError(null); }}>Reset inputs</button><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button">Apply</button></div>
    </form>
  </Modal>;
}
