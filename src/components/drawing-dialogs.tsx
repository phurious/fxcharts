'use client';
import { useState } from 'react';
import { Copy, Download, Eye, EyeOff, LockKeyhole, Save, Settings, Trash2, UnlockKeyhole } from 'lucide-react';
import type { Drawing, DrawingStyle } from '@/lib/types';
import { DRAWING_SPECS, defaultDrawingLevels, importDrawingPackage, parseDrawings, parseDrawingStyle } from '@/lib/drawings';
import { ColorSwatch } from './color-picker';
import { Modal } from './modal';
import { IconButton } from './ui';
import { randomId } from '@/lib/uuid';

export function DrawingSettings({ drawing, onApply, onClose, globallyLocked }: { drawing: Drawing; onApply: (value: Drawing) => void; onClose: () => void; globallyLocked: boolean }) {
  const [color, setColor] = useState(drawing.color);
  const [style, setStyle] = useState<DrawingStyle>({ lineWidth: drawing.type === 'highlighter' ? 12 : 2, lineStyle: 'solid', fontSize: drawing.type === 'emoji' ? 28 : 16, fillOpacity: drawing.type === 'highlighter' ? .3 : .07, icon: 'star', ...drawing.style });
  const [text, setText] = useState(drawing.text ?? '');
  const [points, setPoints] = useState(drawing.points.map(p => ({ ...p })));
  const [cursorLayout, setCursorLayout] = useState(drawing.geometryVersion === 2);
  const [cells, setCells] = useState(drawing.cells ?? [['Setup', 'Value'], ['Entry', '']]);
  const [image, setImage] = useState(drawing.image);
  const [url, setUrl] = useState(drawing.url ?? '');
  const [levels, setLevels] = useState((drawing.style?.fibLevels ?? defaultDrawingLevels(drawing.type)).join(', '));
  const [error, setError] = useState<string | null>(null);
  const locked = globallyLocked || drawing.locked;
  const fib = DRAWING_SPECS[drawing.type].family === 'fibonacci' && drawing.type !== 'fib-spiral';
  const hasText = !!DRAWING_SPECS[drawing.type].text;
  return <Modal title={`${DRAWING_SPECS[drawing.type].name} settings`} onClose={onClose}><form className="form-body" onSubmit={e => {
    e.preventDefault(); if (locked) return;
    try {
      const base = { ...drawing };
      delete base.image;
      delete base.url;
      const next = { ...base, color, points, geometryVersion: cursorLayout ? 2 as const : 1 as const, style: parseDrawingStyle({ ...style, color, ...(fib ? { fibLevels: levels.split(',').map(value => Number(value.trim())) } : {}) }), ...(hasText ? { text } : {}), ...(drawing.type === 'table' ? { cells } : {}), ...(image ? { image } : {}), ...(['linked-post', 'idea'].includes(drawing.type) && url.trim() ? { url: url.trim() } : {}) };
      onApply(parseDrawings([next])[0]); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invalid drawing settings'); }
  }}>
    <div className="indicator-style-row"><span className="indicator-style-title">Color</span><ColorSwatch ariaLabel="Drawing color" disabled={!!locked} value={{ color }} slots={{}} showFavorites onChange={patch => setColor(patch.color)} /></div>
    <label>Line width<input aria-label="Drawing line width" type="number" min={1} max={12} value={style.lineWidth} onChange={e => setStyle(s => ({ ...s, lineWidth: Number(e.target.value) }))} disabled={!!locked} /></label>
    <label>Line style<select aria-label="Drawing line style" value={style.lineStyle} onChange={e => setStyle(s => ({ ...s, lineStyle: e.target.value as DrawingStyle['lineStyle'] }))} disabled={!!locked}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select></label>
    <label className="checkbox-row"><span>Cursor-order geometry<small>First/last clicks define new shape bounds. Calculated tools keep their market values and show pointer guides. Legacy saved layouts are preserved unless you enable this.</small></span><input aria-label="Cursor-order geometry" type="checkbox" checked={cursorLayout} disabled={!!locked} onChange={e => setCursorLayout(e.target.checked)} /></label>
    <label>Fill opacity<input aria-label="Drawing fill opacity" type="range" min={0} max={1} step={.05} value={style.fillOpacity} onChange={e => setStyle(s => ({ ...s, fillOpacity: Number(e.target.value) }))} disabled={!!locked} /></label>
    {hasText && <><label>Text<textarea aria-label="Annotation text" value={text} maxLength={500} onChange={e => setText(e.target.value)} disabled={!!locked} /></label><label>Font size<input aria-label="Annotation font size" type="number" min={10} max={32} value={style.fontSize} onChange={e => setStyle(s => ({ ...s, fontSize: Number(e.target.value) }))} disabled={!!locked} /></label></>}
    {drawing.type === 'icon' && <label>Icon<select aria-label="Drawing icon" value={style.icon} onChange={e => setStyle(s => ({ ...s, icon: e.target.value as DrawingStyle['icon'] }))} disabled={!!locked}><option value="star">Star</option><option value="check">Check mark</option><option value="flag">Flag</option><option value="smile">Smile</option></select></label>}
    {drawing.type === 'emoji' && <><label>Emoji<input aria-label="Emoji character" value={style.emoji ?? '😀'} maxLength={16} onChange={e => setStyle(s => ({ ...s, emoji: e.target.value }))} disabled={!!locked} /></label><label>Font size<input aria-label="Annotation font size" type="number" min={10} max={32} value={style.fontSize} onChange={e => setStyle(s => ({ ...s, fontSize: Number(e.target.value) }))} disabled={!!locked} /></label></>}
    {fib && <label>Level ratios<input aria-label="Fibonacci levels" value={levels} onChange={e => setLevels(e.target.value)} disabled={!!locked} /><small className="muted">Comma-separated ratios, maximum 16 values between -4 and 144 (time projections use integer multiples).</small></label>}
    {drawing.type.startsWith('gann-') && <label>Price units per bar<input aria-label="Gann price units per bar" type="number" step="any" min={.000001} value={style.gannScale ?? ''} placeholder="Auto from anchors" onChange={e => setStyle(s => ({ ...s, gannScale: e.target.value ? Number(e.target.value) : undefined }))} disabled={!!locked} /><small className="muted">1:1 means this price change per chart bar. Gann geometry is not defined by the screen aspect ratio.</small></label>}
    {drawing.type.includes('volume-profile') && <><label>Profile rows<input aria-label="Volume profile rows" type="number" min={4} max={80} value={style.profileRows ?? 24} onChange={e => setStyle(s => ({ ...s, profileRows: Number(e.target.value) }))} disabled={!!locked} /></label><label>Value area fraction<input aria-label="Volume profile value area" type="number" min={.1} max={1} step={.05} value={style.valueArea ?? .7} onChange={e => setStyle(s => ({ ...s, valueArea: Number(e.target.value) }))} disabled={!!locked} /></label><p className="info-box">Estimated from loaded OHLCV candles, with volume distributed through each candle’s high-low range. It is not tick-level or lower-timeframe data.</p></>}
    {['cyclic-lines', 'time-cycles', 'sine-line', 'fib-spiral'].includes(drawing.type) && <label>Cycles / turns<input aria-label="Drawing cycle count" type="number" min={1} max={30} value={style.cycles ?? (drawing.type === 'fib-spiral' ? 4 : 8)} onChange={e => setStyle(s => ({ ...s, cycles: Number(e.target.value) }))} disabled={!!locked} /></label>}
    {drawing.type === 'table' && <div className="drawing-table-editor"><div><label>Rows<input aria-label="Table rows" type="number" min={1} max={8} value={cells.length} disabled={!!locked} onChange={e => { const n = Math.min(8, Math.max(1, Number(e.target.value))); setCells(old => Array.from({ length: n }, (_, i) => old[i] ?? Array(old[0].length).fill(''))); }} /></label><label>Columns<input aria-label="Table columns" type="number" min={1} max={8} value={cells[0].length} disabled={!!locked} onChange={e => { const n = Math.min(8, Math.max(1, Number(e.target.value))); setCells(old => old.map(row => Array.from({ length: n }, (_, i) => row[i] ?? ''))); }} /></label></div><div style={{ gridTemplateColumns: `repeat(${cells[0].length}, minmax(80px,1fr))` }}>{cells.flatMap((row, r) => row.map((cell, c) => <input key={`${r}-${c}`} aria-label={`Table cell ${r + 1},${c + 1}`} value={cell} maxLength={200} disabled={!!locked} onChange={e => setCells(old => old.map((row, i) => row.map((value, j) => i === r && j === c ? e.target.value : value)))} />))}</div></div>}
    {drawing.type === 'image' && <label>Raster image<input aria-label="Drawing image file" type="file" accept="image/png,image/jpeg,image/webp" disabled={!!locked} onChange={async e => { const file = e.target.files?.[0]; if (!file) return; try { if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 130000) throw new Error('Choose a PNG, JPEG or WebP under 130KB'); const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Cannot read image')); reader.readAsDataURL(file); }); setImage(data); setError(null); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Image failed'); } }} /><small className="muted">Local raster files only; no SVG scripts or external image requests. Images count toward the 250KB workspace request limit.</small>{image && <img src={image} alt="Drawing image preview" className="drawing-image-preview" />}</label>}
    {drawing.type === 'linked-post' && <label>X post URL<input aria-label="Linked post URL" value={url} maxLength={1000} disabled={!!locked} onChange={e => setUrl(e.target.value)} /><small className="muted">Stored as a linked card. Third-party post content is not downloaded or embedded.</small></label>}
    {drawing.type === 'image' && image && <button type="button" className="secondary-button" disabled={!!locked} onClick={() => setImage(undefined)}>Remove image</button>}
    <details className="drawing-coordinates"><summary>UTC coordinates ({points.length} anchors)</summary>{points.map((point, i) => <div key={i}><label>Anchor {i + 1} time<input aria-label={`Anchor ${i + 1} UTC time`} type="datetime-local" step={1} value={new Date(point.time * 1000).toISOString().slice(0, 19)} disabled={!!locked} onChange={e => { const time = Date.parse(`${e.target.value}Z`) / 1000; if (Number.isFinite(time)) setPoints(old => old.map((p, j) => i === j ? { ...p, time } : p)); }} /></label><label>Price<input aria-label={`Anchor ${i + 1} price`} type="number" step="any" min={.00000001} value={point.price} disabled={!!locked} onChange={e => setPoints(old => old.map((p, j) => i === j ? { ...p, price: Number(e.target.value) } : p))} /></label></div>)}</details>
    {locked && <p className="info-box">Unlock this drawing in the drawing manager before editing.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={!!locked}>Apply drawing settings</button></div>
  </form></Modal>;
}

export function DrawingManager({ drawings, symbol, locked, authenticated, onChange, onSelect, onEdit, onSave, onSignIn, onClose }: {
  drawings: Drawing[]; symbol: string; locked: boolean; authenticated: boolean;
  onChange: (value: Drawing[]) => void; onSelect: (value: Drawing) => void; onEdit: (id: string) => void;
  onSave: () => Promise<void>; onSignIn: () => void; onClose: () => void;
}) {
  const [allSymbols, setAllSymbols] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const visible = drawings.filter(d => allSymbols || d.symbol === symbol);
  function patch(id: string, changes: Partial<Drawing>) { onChange(drawings.map(d => d.id === id ? { ...d, ...changes } : d)); }
  function exportFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, drawings: visible }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `firstchartview-drawings-${allSymbols ? 'all' : symbol}.json`; link.click(); URL.revokeObjectURL(url);
  }
  return <Modal title="Drawing manager" onClose={onClose} wide><div className="form-body">
    <div className="drawing-manager-actions"><button className="secondary-button" onClick={exportFile}><Download size={15} />Export drawings</button><label className="secondary-button drawing-import-label">Import drawings<input aria-label="Import drawings JSON" type="file" accept="application/json,.json" disabled={locked} onChange={async e => {
      const file = e.target.files?.[0]; if (!file) return;
      try { if (file.size > 250000) throw new Error('Drawing file is too large'); onChange(importDrawingPackage(JSON.parse(await file.text()), drawings)); setError(null); }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Invalid drawing file'); }
      e.target.value = '';
    }} /></label><button className="primary-button" disabled={saving} onClick={async () => {
      if (!authenticated) { onSignIn(); return; }
      setSaving(true); setError(null); try { await onSave(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Save failed'); } finally { setSaving(false); }
    }}><Save size={15} />{saving ? 'Saving…' : authenticated ? 'Save drawings to account' : 'Sign in for account save'}</button></div>
    <label className="checkbox-row"><span>Show all symbols</span><input aria-label="Show drawings for all symbols" type="checkbox" checked={allSymbols} onChange={e => setAllSymbols(e.target.checked)} /></label>
    {!authenticated && <p className="info-box">Guest drawings are temporary. Export them before signing in, then import the file into your account. Account saves use this server.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="drawing-object-list">{visible.map(d => <div key={d.id} data-drawing-object={d.id}><button aria-label={`Select ${DRAWING_SPECS[d.type].name} drawing`} onClick={() => { onSelect(d); onClose(); }}><strong>{DRAWING_SPECS[d.type].name}</strong><small>{d.symbol} · {d.points.length} anchors{d.hidden ? ' · hidden' : ''}{d.locked ? ' · locked' : ''}</small></button><IconButton icon={d.hidden ? EyeOff : Eye} label={`Toggle visibility of ${d.id}`} disabled={locked} onClick={() => patch(d.id, { hidden: !d.hidden })} /><IconButton icon={d.locked ? LockKeyhole : UnlockKeyhole} label={`Toggle lock of ${d.id}`} disabled={locked} onClick={() => patch(d.id, { locked: !d.locked })} /><IconButton icon={Settings} label={`Settings for ${d.id}`} disabled={locked || d.locked} onClick={() => onEdit(d.id)} /><IconButton icon={Copy} label={`Duplicate ${d.id}`} disabled={locked} onClick={() => { try { onChange(parseDrawings([...drawings, { ...structuredClone(d), id: randomId(), locked: false }])); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Duplicate failed'); } }} /><IconButton icon={Trash2} label={`Delete ${d.id}`} disabled={locked || d.locked} onClick={() => onChange(drawings.filter(value => value.id !== d.id))} /></div>)}{!visible.length && <p className="empty-state">No drawings for this selection. Choose a tool and draw on the chart.</p>}</div>
    <p className="muted small">Imports append to your drawings and use new IDs. Locking prevents movement, edits and deletion. Each user’s saved drawings remain private.</p>
    <div className="modal-actions"><button className="secondary-button" onClick={onClose}>Done</button></div>
  </div></Modal>;
}
