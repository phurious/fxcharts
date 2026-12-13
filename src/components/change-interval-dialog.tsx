'use client';
import { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import type { Interval } from '@/lib/types';
import { intervalDescription, parseIntervalInput } from '@/lib/timeframes';
import { Modal } from './modal';

export function ChangeIntervalDialog({ initialValue, onChange, onClose, secondsProvider = false }: { initialValue: string; onChange: (interval: Interval) => void; onClose: () => void; secondsProvider?: boolean }) {
  const [value, setValue] = useState(initialValue), [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const interval = parseIntervalInput(value);
  return <Modal title="Change interval" className="change-interval-dialog" heading="Change interval" onClose={onClose}>
    <span className="interval-info" title={secondsProvider ? 'Numbers mean seconds on this archive. Add m, h, D, W or M for minutes, hours, days, weeks or calendar months.' : 'Numbers mean minutes. Add h, D, W or M for hours, days, weeks or calendar months.'}><Info size={16} aria-hidden="true" /></span>
    <form onSubmit={event => { event.preventDefault(); if (!interval) { setError('Enter minutes or an interval such as 1h, 1D, 1W or 1M.'); return; } try { onChange(interval); onClose(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'This interval is unavailable.'); } }}>
      <input ref={input} autoFocus aria-label="Chart interval" aria-describedby="interval-description" aria-invalid={!!error} value={value} maxLength={8} autoComplete="off" spellCheck={false} onChange={event => { setValue(event.target.value); setError(null); }} />
      <p id="interval-description" aria-live="polite" className={error ? 'interval-error' : ''}>{error ?? (interval ? intervalDescription(interval, secondsProvider) : value ? 'Enter a valid interval' : 'Enter minutes or a timeframe')}</p>
      <button type="submit" className="sr-only">Apply interval</button>
    </form>
  </Modal>;
}
