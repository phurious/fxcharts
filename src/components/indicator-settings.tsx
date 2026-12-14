'use client';
import { useState } from 'react';
import { INDICATOR_INFO } from '@/lib/instruments';
import { DEFAULT_INDICATOR_SETTINGS, parseIndicatorSettings, resolveIndicatorSettings } from '@/lib/indicator-settings';
import type { IndicatorInputs, TechnicalIndicator } from '@/lib/types';
import { Modal } from './modal';

export const FIELD_LABELS: Record<string, string> = { period: 'Length', multiplier: 'Standard deviations', fast: 'Fast length', slow: 'Slow length', signal: 'Signal smoothing' };
export function IndicatorSettingsDialog({ indicator, value, onSave, onClose, locked = false }: { indicator: TechnicalIndicator; value?: IndicatorInputs; onSave: (value: IndicatorInputs) => void; onClose: () => void; locked?: boolean }) {
  const initial = resolveIndicatorSettings(value)[indicator];
  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial).map(([key, number]) => [key, String(number)])));
  const [error, setError] = useState<string | null>(null);
  return <Modal title={`${indicator} settings`} onClose={onClose}>
    <form className="form-body indicator-settings-form" noValidate onSubmit={event => {
      event.preventDefault();
      if (locked) return;
      try {
        const inputs = Object.fromEntries(Object.entries(fields).map(([key, text]) => [key, text.trim() ? Number(text) : NaN]));
        onSave(parseIndicatorSettings({ ...value, [indicator]: inputs }));
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Invalid indicator inputs');
        event.currentTarget.querySelector<HTMLInputElement>('input')?.focus();
      }
    }}>
      <p className="muted">{INDICATOR_INFO[indicator].name}</p>
      {Object.entries(fields).map(([key, text], index) => <label key={key}>{FIELD_LABELS[key]}<input autoFocus={index === 0} aria-label={`${indicator} ${FIELD_LABELS[key]}`} aria-invalid={!!error} aria-describedby={error ? 'indicator-input-error' : undefined} type="number" inputMode={key === 'multiplier' ? 'decimal' : 'numeric'} min={key === 'multiplier' ? .01 : 1} max={key === 'multiplier' ? 10 : 500} step={key === 'multiplier' ? .1 : 1} value={text} disabled={locked} onChange={event => { setFields(previous => ({ ...previous, [key]: event.target.value })); setError(null); }} /></label>)}
      {error && <p id="indicator-input-error" className="form-error" role="alert">{error}</p>}
      {locked && <p className="muted">Unlock indicators to edit these inputs.</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" disabled={locked} onClick={() => { setFields(Object.fromEntries(Object.entries(DEFAULT_INDICATOR_SETTINGS[indicator]).map(([key, number]) => [key, String(number)]))); setError(null); }}>Reset defaults</button><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={locked}>Apply</button></div>
    </form>
  </Modal>;
}
