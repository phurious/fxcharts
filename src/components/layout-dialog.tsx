'use client';
import { useEffect, useState } from 'react';
import { Columns2, Download, Grid2X2, LayoutPanelTop, Save, Trash2, Upload } from 'lucide-react';
import type { ChartLayout, SavedChartLayout, Workspace } from '@/lib/types';
import { RequestError, requestJson } from '@/lib/hooks';
import {
  deleteLocalSavedLayout,
  exportSavedLayoutJson,
  extractLayoutSnapshot,
  parseImportedLayoutJson,
  summarizeChartSetup,
  summarizeSavedLayout,
  upsertLocalSavedLayout,
  writeLocalSavedLayouts,
} from '@/lib/layout-storage';
import { Modal } from './modal';
import { IconButton } from './ui';

export function LayoutDialog({ config, records, selectedId, onArrangement, onLinkTimeframes, onLinkCrosshair, onLoad, onSaved, onDeleted, onClose, authenticated, workspace }: {
  config: ChartLayout; records: SavedChartLayout[]; selectedId: string | null;
  onArrangement: (value: ChartLayout['arrangement']) => void;
  onLinkTimeframes: (value: boolean) => void; onLinkCrosshair: (value: boolean) => void;
  onLoad: (layout: SavedChartLayout) => void; onSaved: (layout: SavedChartLayout) => void;
  onDeleted: (id: string) => void; onClose: () => void;
  authenticated: boolean; onSignIn?: () => void;
  workspace: Workspace;
}) {
  const existing = records.find(record => record.id === selectedId);
  const [name, setName] = useState(() => existing?.name ?? 'Forex workspace');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (existing) setName(existing.name); }, [existing?.id, existing?.name]);

  const currentSummary = summarizeChartSetup(config, workspace.drawings.length);

  async function save(update: boolean, override?: { name: string; config: ChartLayout; snapshot?: SavedChartLayout['snapshot'] }) {
    const targetName = (override?.name ?? name).trim();
    if (!targetName) return;
    setBusy(true);
    setError(null);
    const snapshot = override?.snapshot ?? extractLayoutSnapshot(workspace);
    const targetConfig = override?.config ?? config;
    try {
      let saved: SavedChartLayout;
      try {
        const result = await requestJson<{ layout: SavedChartLayout }>(
          update && selectedId ? `/api/layouts?id=${encodeURIComponent(selectedId)}` : '/api/layouts',
          {
            method: update && selectedId ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: targetName, config: targetConfig, workspace: override ? undefined : workspace, snapshot }),
          },
        );
        saved = result.layout;
        writeLocalSavedLayouts([saved, ...records.filter(item => item.id !== saved.id)]);
      } catch (cause) {
        if (cause instanceof RequestError && cause.status === 401) {
          saved = upsertLocalSavedLayout(update ? selectedId : null, { name: targetName, config: targetConfig, snapshot });
        } else {
          throw cause;
        }
      }
      onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Layout save failed');
    } finally {
      setBusy(false);
    }
  }

  function downloadJson(target: Pick<SavedChartLayout, 'name' | 'config' | 'snapshot'>) {
    const slug = target.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layout';
    const url = URL.createObjectURL(new Blob([exportSavedLayoutJson(target)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `fxcharts-layout-${slug}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return <Modal title="Chart layouts" onClose={onClose} wide><div className="form-body layout-dialog-body">
    <h3>Chart arrangement</h3>
    <div className="arrangement-options">
      {([{ id: 'single', label: 'Single chart', icon: LayoutPanelTop }, { id: 'two-columns', label: 'Two charts', icon: Columns2 }, { id: 'four-grid', label: 'Four charts', icon: Grid2X2 }] as const).map(choice => (
        <button key={choice.id} aria-pressed={config.arrangement === choice.id} className={config.arrangement === choice.id ? 'selected' : ''} onClick={() => onArrangement(choice.id)}>
          <choice.icon size={27} /><span>{choice.label}</span>
        </button>
      ))}
    </div>
    <div className="layout-links">
      <label className="checkbox-row"><span>Synchronize timeframes<small>Changing any pane&apos;s interval updates every chart</small></span><input type="checkbox" checked={config.syncTimeframe} onChange={e => onLinkTimeframes(e.target.checked)} /></label>
      <label className="checkbox-row"><span>Synchronize crosshairs<small>Show the same time using each chart&apos;s own price</small></span><input type="checkbox" checked={config.syncCrosshair} onChange={e => onLinkCrosshair(e.target.checked)} /></label>
    </div>
    <div className="layout-save-fields">
      <label htmlFor="layout-name">
        Layout name
        <input id="layout-name" autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Name this chart setup" onKeyDown={e => { if (e.key === 'Enter' && name.trim() && !busy) { e.preventDefault(); void save(Boolean(existing && existing.name.trim().toLowerCase() === name.trim().toLowerCase())); } }} />
      </label>
      <div>
        <button type="button" className="primary-button" disabled={busy || !name.trim()} onClick={() => void save(false)}>
          <Save size={14} />Save as new layout
        </button>
        {existing && (
          <button type="button" className="secondary-button" disabled={busy || !name.trim()} onClick={() => void save(true)}>
            Update “{existing.name}”
          </button>
        )}
        <button type="button" className="secondary-button" title="Export current chart setup as JSON" onClick={() => downloadJson({ name: name.trim() || 'workspace', config, snapshot: extractLayoutSnapshot(workspace) })}>
          <Download size={14} />Export
        </button>
        <label className="secondary-button drawing-import-label" title="Import a saved chart layout JSON">
          <Upload size={14} />Import
          <input
            aria-label="Import chart layout JSON"
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                if (file.size > 2_500_000) throw new Error('Layout file is too large');
                const imported = parseImportedLayoutJson(await file.text());
                let uniqueName = imported.name;
                if (records.some(r => r.name.toLowerCase() === uniqueName.toLowerCase())) {
                  uniqueName = `${uniqueName} (${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`.slice(0, 60);
                }
                setName(uniqueName);
                await save(false, { ...imported, name: uniqueName });
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : 'Invalid layout file');
              }
            }}
          />
        </label>
      </div>
    </div>
    <p className="muted small" data-testid="layout-current-summary">
      Current setup: {currentSummary.charts} chart{currentSummary.charts === 1 ? '' : 's'} ({currentSummary.symbols.join(', ')}) · {currentSummary.indicators} indicator{currentSummary.indicators === 1 ? '' : 's'} · {currentSummary.drawings} drawing{currentSummary.drawings === 1 ? '' : 's'}
    </p>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="saved-layout-heading">
      <h3>Saved layouts</h3>
      <span>{records.length} / 20 · {authenticated ? 'saved to your account' : 'saved on this server'}</span>
    </div>
    <div className="saved-layout-list">
      {records.map(record => {
        const meta = summarizeSavedLayout(record);
        return (
          <div key={record.id} className={record.id === selectedId ? 'selected-record' : ''} data-testid="saved-layout-row">
            <button aria-label={`Load layout ${record.name}`} onClick={() => { onLoad(record); onClose(); }}>
              <strong>{record.name}</strong>
              <small>
                {meta.charts} chart{meta.charts === 1 ? '' : 's'} ({meta.symbols.join(', ')}) · {meta.indicators} indicator{meta.indicators === 1 ? '' : 's'} · {meta.drawings} drawing{meta.drawings === 1 ? '' : 's'}
              </small>
            </button>
            <IconButton icon={Download} label={`Export saved layout ${record.name}`} disabled={busy} onClick={() => downloadJson(record)} />
            <IconButton icon={Trash2} label={`Delete saved layout ${record.name}`} disabled={busy} onClick={async () => {
              if (!window.confirm(`Delete the saved layout “${record.name}”? Your current workspace will be kept.`)) return;
              setBusy(true); setError(null);
              try {
                try {
                  await requestJson(`/api/layouts?id=${encodeURIComponent(record.id)}`, { method: 'DELETE' });
                } catch (cause) {
                  if (!(cause instanceof RequestError && cause.status === 401)) throw cause;
                }
                deleteLocalSavedLayout(record.id);
                onDeleted(record.id);
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : 'Delete failed');
              } finally {
                setBusy(false);
              }
            }} />
          </div>
        );
      })}
      {!records.length && <p className="muted small">No saved layouts yet. Enter a name above and click Save as new layout.</p>}
    </div>
    <p className="muted small">Saved layouts capture chart arrangement, symbols, timeframes, all built-in and Pine indicators (with inputs, styles, and pane heights), and chart drawings.</p>
    <div className="modal-actions"><button className="secondary-button" onClick={onClose}>Done</button></div>
  </div></Modal>;
}
