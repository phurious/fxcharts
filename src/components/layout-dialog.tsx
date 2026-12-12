'use client';
import { useEffect, useState } from 'react';
import { Columns2, Grid2X2, LayoutPanelTop, Save, Trash2 } from 'lucide-react';
import type { ChartLayout, SavedChartLayout, Workspace } from '@/lib/types';
import { requestJson } from '@/lib/hooks';
import { chartCount } from '@/lib/layouts';
import { Modal } from './modal';
import { IconButton } from './ui';

export function LayoutDialog({ config, records, selectedId, onArrangement, onLinkTimeframes, onLinkCrosshair, onLoad, onSaved, onDeleted, onClose, authenticated, onSignIn, workspace }: {
  config: ChartLayout; records: SavedChartLayout[]; selectedId: string | null;
  onArrangement: (value: ChartLayout['arrangement']) => void;
  onLinkTimeframes: (value: boolean) => void; onLinkCrosshair: (value: boolean) => void;
  onLoad: (layout: SavedChartLayout) => void; onSaved: (layout: SavedChartLayout) => void;
  onDeleted: (id: string) => void; onClose: () => void;
  authenticated: boolean; onSignIn: () => void;
  workspace: Workspace;
}) {
  const [name, setName] = useState('Market overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = records.find(record => record.id === selectedId);
  useEffect(() => { if (existing) setName(existing.name); }, [existing?.id, existing?.name]);
  async function save(update: boolean) {
    if (!authenticated) { onSignIn(); return; }
    setBusy(true); setError(null);
    try {
      const result = await requestJson<{ layout: SavedChartLayout }>(update ? `/api/layouts?id=${encodeURIComponent(selectedId!)}` : '/api/layouts', { method: update ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, config, workspace }) });
      onSaved(result.layout);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Layout save failed'); }
    finally { setBusy(false); }
  }
  return <Modal title="Chart layouts" onClose={onClose} wide><div className="form-body layout-dialog-body">
    <h3>Chart arrangement</h3><div className="arrangement-options">{([{ id: 'single', label: 'Single chart', icon: LayoutPanelTop }, { id: 'two-columns', label: 'Two charts', icon: Columns2 }, { id: 'four-grid', label: 'Four charts', icon: Grid2X2 }] as const).map(choice => <button key={choice.id} aria-pressed={config.arrangement === choice.id} className={config.arrangement === choice.id ? 'selected' : ''} onClick={() => onArrangement(choice.id)}><choice.icon size={27} /><span>{choice.label}</span></button>)}</div>
    <div className="layout-links"><label className="checkbox-row"><span>Synchronize timeframes<small>Changing any pane's interval updates every chart</small></span><input type="checkbox" checked={config.syncTimeframe} onChange={e => onLinkTimeframes(e.target.checked)} /></label><label className="checkbox-row"><span>Synchronize crosshairs<small>Show the same time using each chart's own price</small></span><input type="checkbox" checked={config.syncCrosshair} onChange={e => onLinkCrosshair(e.target.checked)} /></label></div>
    <div className="layout-save-fields"><label htmlFor="layout-name">Layout name<input id="layout-name" value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Name this chart setup" /></label><div><button className="primary-button" disabled={busy || !name.trim()} onClick={() => save(false)}><Save size={14} />Save as new layout</button>{existing && <button className="secondary-button" disabled={busy || !name.trim()} onClick={() => save(true)}>Update selected layout</button>}</div></div>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="saved-layout-heading"><h3>Saved layouts</h3><span>{authenticated ? `${records.length} / 20 · private to your account` : 'Sign in to save your chart setups'}</span></div><div className="saved-layout-list">{records.map(record => <div key={record.id} className={record.id === selectedId ? 'selected-record' : ''}><button aria-label={`Load layout ${record.name}`} onClick={() => { onLoad(record); onClose(); }}><strong>{record.name}</strong><small>{chartCount(record.config.arrangement)} chart{chartCount(record.config.arrangement) > 1 ? 's' : ''} · {record.config.syncTimeframe ? 'Linked' : 'Independent'} intervals</small></button><IconButton icon={Trash2} label={`Delete saved layout ${record.name}`} disabled={busy} onClick={async () => {
      if (!window.confirm(`Delete the saved layout “${record.name}”? Your current workspace will be kept.`)) return;
      setBusy(true); setError(null);
      try { await requestJson(`/api/layouts?id=${encodeURIComponent(record.id)}`, { method: 'DELETE' }); onDeleted(record.id); }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Delete failed'); }
      finally { setBusy(false); }
    }} /></div>)}{!records.length && <p className="muted small">No saved layouts yet. Save your current chart setup above.</p>}</div>
    <p className="muted small">The working grid is autosaved. Named presets change only when you save or update them. Reducing the visible chart count keeps hidden chart settings. Replay currently requires a single-chart view.</p>
    <div className="modal-actions"><button className="secondary-button" onClick={onClose}>Done</button></div>
  </div></Modal>;
}
