'use client';
import { useState } from 'react';
import type { CustomScriptInput, CustomScriptInputValue, CustomScriptInstance } from '@/lib/types';
import { customScriptInputError, customScriptInputTime, CUSTOM_SCRIPT_SOURCES } from '@/lib/customScript-input-values';
import { Modal } from './modal';

// The Pine input renderer shared by the inputs dialog and the settings dialog.
export function CustomScriptInputControl({ input, value, onChange, values }: { input: CustomScriptInput; value: CustomScriptInputValue; onChange: (value: CustomScriptInputValue) => void; values?: Record<string, CustomScriptInputValue> }) {
  const change = (next: CustomScriptInputValue) => onChange(next);
  const disabled = input.active === false;
  const attrs = { 'aria-label': input.name, disabled, title: input.tooltip };
  if (input.type === 'bool') return <input {...attrs} type="checkbox" checked={value === true} onChange={event => change(event.target.checked)} />;
  const options = input.type === 'source' ? CUSTOM_SCRIPT_SOURCES : input.options;
  if (options) return <select {...attrs} value={String(value)} onChange={event => change(['int', 'float'].includes(input.type) ? Number(event.target.value) : event.target.value)}>{options.map(option => <option key={String(option)} value={String(option)}>{input.type === 'source' ? String(option).toUpperCase() : String(option)}</option>)}</select>;
  if (input.type === 'text_area') return <textarea {...attrs} value={String(value)} rows={3} maxLength={500} onChange={event => change(event.target.value)} />;
  if (input.type === 'time') return <input {...attrs} type="datetime-local" step={1} required value={customScriptInputTime(value)} onChange={event => change(event.target.value ? Date.parse(event.target.value + 'Z') : '')} />;
  if (input.type === 'color') {
    const color = String(value), alpha = color.length === 9 ? parseInt(color.slice(7), 16) : 255;
    return <span className="customScript-color-input"><input {...attrs} type="color" value={color.slice(0, 7)} onChange={event => change(event.target.value + (color.length === 9 ? color.slice(7) : ''))} /><input aria-label={input.name + ' opacity'} title="Opacity (%)" disabled={disabled} type="number" min={0} max={100} value={Math.round(alpha / 255 * 100)} onChange={event => { const opacity = Math.max(0, Math.min(100, Number(event.target.value))); change(color.slice(0, 7) + Math.round(opacity / 100 * 255).toString(16).padStart(2, '0')); }} /><span>%</span></span>;
  }
  const numeric = ['int', 'float', 'price'].includes(input.type);
  return <input {...attrs} type={numeric ? 'number' : 'text'} min={input.minval} max={input.maxval} step={input.step ?? (input.type === 'int' ? 1 : 'any')} required={numeric} value={String(value)} maxLength={500} placeholder={input.type === 'timeframe' ? 'Chart timeframe' : input.type === 'session' ? '0000-2359' : undefined} onChange={event => change(numeric && event.target.value !== '' ? Number(event.target.value) : event.target.value)} />;
}

export function CustomScriptInputsDialog({ instance, inputs, onSave, onClose }: { instance: CustomScriptInstance; inputs: CustomScriptInput[]; onSave: (inputs: Record<string, CustomScriptInputValue>) => void; onClose: () => void }) {
  const defaults = Object.fromEntries(inputs.map(input => [input.id, input.defval]));
  const [values, setValues] = useState<Record<string, CustomScriptInputValue>>({ ...defaults, ...instance.inputs });
  const [error, setError] = useState<string | null>(null);
  const change = (id: string, value: CustomScriptInputValue) => { setError(null); setValues(previous => ({ ...previous, [id]: value })); };
  const control = (input: CustomScriptInput) => {
    const value = values[input.id] ?? input.defval, disabled = input.active === false;
    const attrs = { 'aria-label': input.name, disabled, title: input.tooltip };
    if (input.type === 'bool') return <input {...attrs} type="checkbox" checked={value === true} onChange={event => change(input.id, event.target.checked)} />;
    const options = input.type === 'source' ? CUSTOM_SCRIPT_SOURCES : input.options;
    if (options) return <select {...attrs} value={String(value)} onChange={event => change(input.id, ['int', 'float'].includes(input.type) ? Number(event.target.value) : event.target.value)}>{options.map(option => <option key={String(option)} value={String(option)}>{input.type === 'source' ? String(option).toUpperCase() : String(option)}</option>)}</select>;
    if (input.type === 'text_area') return <textarea {...attrs} value={String(value)} rows={3} maxLength={500} onChange={event => change(input.id, event.target.value)} />;
    if (input.type === 'time') return <input {...attrs} type="datetime-local" step={1} required value={customScriptInputTime(value)} onChange={event => change(input.id, event.target.value ? Date.parse(event.target.value + 'Z') : '')} />;
    if (input.type === 'color') {
      const color = String(value), alpha = color.length === 9 ? parseInt(color.slice(7), 16) : 255;
      return <span className="customScript-color-input"><input {...attrs} type="color" value={color.slice(0, 7)} onChange={event => change(input.id, event.target.value + (color.length === 9 ? color.slice(7) : ''))} /><input aria-label={input.name + ' opacity'} title="Opacity (%)" disabled={disabled} type="number" min={0} max={100} value={Math.round(alpha / 255 * 100)} onChange={event => { const opacity = Math.max(0, Math.min(100, Number(event.target.value))); change(input.id, color.slice(0, 7) + Math.round(opacity / 100 * 255).toString(16).padStart(2, '0')); }} /><span>%</span></span>;
    }
    const numeric = ['int', 'float', 'price'].includes(input.type);
    return <input {...attrs} type={numeric ? 'number' : 'text'} min={input.minval} max={input.maxval} step={input.step ?? (input.type === 'int' ? 1 : 'any')} required={numeric} value={String(value)} maxLength={500} placeholder={input.type === 'timeframe' ? 'Chart timeframe' : input.type === 'session' ? '0000-2359' : undefined} onChange={event => change(input.id, numeric && event.target.value !== '' ? Number(event.target.value) : event.target.value)} />;
  };
  const groups = [...new Set(inputs.map(input => input.group ?? ''))];
  return <Modal title={instance.name + ' settings'} onClose={onClose}><form className="form-body customScript-input-form" onSubmit={event => {
    event.preventDefault();
    for (const input of inputs) { const message = customScriptInputError(input, values[input.id]); if (message) { setError(message); return; } }
    onSave(Object.fromEntries(inputs.map(input => [input.id, values[input.id]]))); onClose();
  }}>
    <h3>Inputs</h3>
    {groups.map(group => <fieldset key={group} className="customScript-input-group">{group && <legend>{group}</legend>}{inputs.filter(input => (input.group ?? '') === group).map(input => <label key={input.id} className={input.type === 'bool' ? 'checkbox-row' : ''}><span title={input.tooltip}>{input.name}</span>{control(input)}{input.confirm && <small className="muted">Apply with Ok to confirm this value.</small>}</label>)}</fieldset>)}
    {!inputs.length && <p className="muted">This script has no configurable inputs.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setValues(defaults); setError(null); }}>Reset defaults</button><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button">Ok</button></div>
  </form></Modal>;
}
