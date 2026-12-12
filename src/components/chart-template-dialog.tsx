'use client';
import { useState } from 'react';
import { Modal } from './modal';
export function ChartTemplateDialog({ onSave, onClose }: { onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(''), [error, setError] = useState<string | null>(null);
  return <Modal title="Save chart template" onClose={onClose}><form className="form-body" onSubmit={event => { event.preventDefault(); try { onSave(name.trim()); onClose(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save template.'); } }}>
    <label>Template name<input autoFocus required maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label><p className="muted">Save chart style, indicators and display settings. Templates belong to this account in this browser; applying one keeps the chart's symbol, interval and drawings.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button">Save template</button></div>
  </form></Modal>;
}
