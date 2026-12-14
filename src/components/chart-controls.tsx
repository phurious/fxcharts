'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, ChevronDown, Plus, Star } from 'lucide-react';
import { chartTime, marketTimestamp } from '@/lib/chart-time';
import type { Candle, Workspace } from '@/lib/types';
import { Modal } from './modal';
import { intervalDescription, intervalMinutes, isInterval, isSecondsInterval } from '@/lib/timeframes';
import type { Interval } from '@/lib/types';
import { ChartStyleIcon } from './chart-style-icons';

export function ToolbarChoice({ label, value, choices, onChange, className, icon, disabled = false, actionMenu = false, onCustomInterval, secondsProvider = false, tickCharts = false, favoriteIntervals = [], onToggleFavoriteInterval }: {
  label: string; value: string; choices: { value: string; label: string; group?: string; disabled?: boolean; reason?: string }[]; onChange: (value: string) => void; className: string; icon?: ReactNode; disabled?: boolean; actionMenu?: boolean; onCustomInterval?: () => void; secondsProvider?: boolean; tickCharts?: boolean; favoriteIntervals?: string[]; onToggleFavoriteInterval?: (interval: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const hasSecondsChoices = choices.some(c => isSecondsInterval(c.value));
  const [collapsed, setCollapsed] = useState<string[]>(() => hasSecondsChoices ? ['Ticks'] : ['Ticks', 'Seconds']);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const timeframe = label === 'Chart timeframe';
  const chartType = label === 'Chart type' || label === 'Chart style';
  useLayoutEffect(() => {
    if (!open || !menu.current || !trigger.current) return;
    const element = menu.current;
    element.showPopover();
    const position = () => {
      const anchor = trigger.current!.getBoundingClientRect();
      if (className.includes('field-choice') && !chartType) element.style.width = `${anchor.width}px`;
      const below = window.innerHeight - anchor.bottom - 12;
      const above = anchor.top - 12;
      const upwards = below < Math.min(element.scrollHeight, 180) && above > below;
      element.style.maxHeight = `${Math.max(80, upwards ? above : below)}px`;
      const bounds = element.getBoundingClientRect();
      element.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - bounds.width - 8))}px`;
      element.style.top = `${upwards ? Math.max(8, anchor.top - bounds.height - 4) : anchor.bottom + 4}px`;
    };
    position();
    (element.querySelector<HTMLButtonElement>('[aria-checked=true]') ?? element.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => { window.removeEventListener('resize', position); window.removeEventListener('scroll', position, true); };
  }, [open, className]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return <div ref={root} className={`${className} toolbar-choice`}>
      <button ref={trigger} className="toolbar-choice-trigger" disabled={disabled} aria-label={`Choose ${label.toLowerCase()}`} aria-haspopup="menu" aria-expanded={open} title={label} onClick={() => setOpen(value => !value)}>{icon ?? (timeframe && favoriteIntervals.includes(value) ? '★ ' : '') + choices.find(choice => choice.value === value)?.label}{className.includes('field-choice') && <ChevronDown size={16} />}</button>
    {!actionMenu && <select className="toolbar-choice-native" aria-label={label} value={value} disabled={disabled} tabIndex={-1} onChange={event => { const selected = choices.find(choice => choice.value === event.target.value); if (!selected?.disabled) onChange(event.target.value); setOpen(false); }}>{choices.filter(choice => !(chartType && choice.group === 'ticks' && !tickCharts && choice.value !== value)).map(choice => <option key={choice.value} value={choice.value} disabled={disabled || choice.disabled}>{choice.label}</option>)}</select>}
    {open && <div ref={menu} popover="manual" className={`toolbar-choice-menu ${chartType ? 'chart-type-menu' : ''} ${timeframe ? 'timeframe-menu' : ''}`} role="menu" aria-label={`${label} options`} onKeyDown={event => {
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); buttons[(index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus(); }
      if (event.key === 'Home') { event.preventDefault(); buttons[0]?.focus(); }
      if (event.key === 'End') { event.preventDefault(); buttons.at(-1)?.focus(); }
    }}>{timeframe && <><button className="custom-interval-action" role="menuitem" disabled={!onCustomInterval} onClick={() => { setOpen(false); onCustomInterval?.(); }}><Plus size={22} /><span>Add custom interval…</span></button>{(['Ticks', 'Seconds'] as const).filter(group => !(group === 'Seconds' && (secondsProvider || hasSecondsChoices)) && !(group === 'Ticks' && tickCharts)).map(group => <div className="timeframe-section" key={group}><button className="toolbar-menu-group" role="menuitem" aria-expanded={!collapsed.includes(group)} onClick={() => setCollapsed(current => current.includes(group) ? current.filter(item => item !== group) : [...current, group])}><span>{group}</span><ChevronDown size={14} style={{ transform: collapsed.includes(group) ? undefined : 'rotate(180deg)' }} /></button>{!collapsed.includes(group) && <p className="timeframe-unavailable">{group === 'Ticks' ? 'Requires a complete source trade stream.' : 'Second-resolution candle history is not connected.'}</p>}</div>)}</>}{choices.map((choice, index) => {
      const choiceDisabled = chartType && choice.group === 'ticks' && !tickCharts ? true : choice.disabled;
      const hidden = chartType && choice.group === 'ticks' && !tickCharts && choice.value !== value;
      if (hidden) return null;
      const intervalGroup = (key: string) => isSecondsInterval(key) ? 'Seconds' : intervalMinutes(key) >= 1440 ? 'Days' : intervalMinutes(key) >= 60 && intervalMinutes(key) % 60 === 0 ? 'Hours' : 'Minutes';
      const favorite = timeframe && favoriteIntervals.includes(choice.value);
      const group = timeframe ? (favorite ? 'Favorites' : intervalGroup(choice.value)) : '';
      const previousGroup = timeframe && index > 0 ? (favoriteIntervals.includes(choices[index - 1].value) ? 'Favorites' : intervalGroup(choices[index - 1].value)) : '';
      const isGroupCollapsed = group === 'Seconds' && hasSecondsChoices ? collapsed.includes('Seconds-live') : collapsed.includes(group);
      const toggleKey = group === 'Seconds' && hasSecondsChoices ? 'Seconds-live' : group;
      return <div key={choice.value}>
        {chartType && index > 0 && choice.group !== choices[index - 1].group && <div className="chart-type-divider" />}
        {group && group !== previousGroup && <button className="toolbar-menu-group" role="menuitem" aria-expanded={!isGroupCollapsed} onClick={() => setCollapsed(current => current.includes(toggleKey) ? current.filter(item => item !== toggleKey) : [...current, toggleKey])}><span>{group}</span><ChevronDown size={14} style={{ transform: isGroupCollapsed ? undefined : 'rotate(180deg)' }} /></button>}
        {(!timeframe || !isGroupCollapsed) && <div className={`timeframe-row ${favorite ? 'favorite' : ''}`}>
          <button className="timeframe-option" role={actionMenu ? 'menuitem' : 'menuitemradio'} disabled={choiceDisabled} title={choice.reason} aria-description={choice.reason} aria-label={choice.label} aria-checked={actionMenu ? undefined : choice.value === value} onClick={() => { onChange(choice.value); setOpen(false); trigger.current?.focus(); }}>
            {chartType && <ChartStyleIcon type={choice.value} />}
            <span>{timeframe && isInterval(choice.value) ? intervalDescription(choice.value) : choice.label}</span>
            {!actionMenu && !chartType && !timeframe && choice.value === value && <Check className="menu-selection-check" size={16} aria-hidden="true" />}
          </button>
          {timeframe && onToggleFavoriteInterval && <button className="timeframe-favorite" role="menuitem" aria-label={(favorite ? 'Remove ' : 'Add ') + choice.label + (favorite ? ' from' : ' to') + ' favorites'} aria-pressed={favorite} title={favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => onToggleFavoriteInterval(choice.value)}><Star size={14} aria-hidden="true" /></button>}
        </div>}
      </div>;
    })}</div>}
  </div>;
}

export function CustomIntervalDialog({ onAdd, onClose }: { onAdd: (interval: Interval) => void; onClose: () => void }) {
  const [amount, setAmount] = useState('1'), [unit, setUnit] = useState('minutes'), [error, setError] = useState<string | null>(null);
  const maximum: Record<string, number> = { minutes: 1440, hours: 24, days: 365, weeks: 52, months: 12 };
  return <Modal title="Add custom interval" onClose={onClose}><form className="form-body" onSubmit={event => { event.preventDefault(); const value = Number(amount), key = unit === 'months' ? value + 'M' : String(value * ({ minutes: 1, hours: 60, days: 1440, weeks: 10080 }[unit] ?? 1)); if (!Number.isInteger(value) || value < 1 || value > maximum[unit] || !isInterval(key)) { setError('Enter a whole number within the selected unit’s range.'); return; } try { onAdd(key); onClose(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add interval.'); } }}><label>Interval<input autoFocus aria-label="Custom interval amount" type="number" min="1" max={maximum[unit]} step="1" required value={amount} onChange={event => { setAmount(event.target.value); setError(null); }} /></label><label>Unit<select aria-label="Custom interval unit" value={unit} onChange={event => { setUnit(event.target.value); setError(null); }}>{['minutes', 'hours', 'days', 'weeks', 'months'].map(unit => <option key={unit}>{unit}</option>)}</select></label><p className="muted small">When needed, the selected exchange’s smaller candles are combined into this interval. Weeks start on Monday; months follow calendar boundaries.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">Add interval</button></div></form></Modal>;
}

export function GoToDateDialog({ candles, timezone, onNavigate, onClose }: {
  candles: Candle[]; timezone: Workspace['timezone']; onNavigate: (time: number) => boolean; onClose: () => void;
}) {
  const zone = timezone ?? 'UTC';
  const offset = zone === 'Asia/Kolkata' ? 19800 : 0;
  const [date, setDate] = useState(new Date(((candles.at(-1)?.time ?? Date.now() / 1000) + offset) * 1000).toISOString().slice(0, 16));
  const [error, setError] = useState<string | null>(null);
  return <Modal title="Go to date" onClose={onClose}>
    <form className="form-body" onSubmit={event => {
      event.preventDefault();
      const time = marketTimestamp(Date.parse(`${date}Z`) / 1000, zone);
      if (!Number.isFinite(time) || !onNavigate(time)) {
        setError('Choose a date within the loaded chart history.');
        return;
      }
      onClose();
    }}>
      <label>Date and time ({zone === 'Asia/Kolkata' ? 'UTC+5:30' : 'UTC'})<input aria-label="Go to date and time" autoFocus type="datetime-local" required value={date} onChange={event => { setDate(event.target.value); setError(null); }} /></label>
      {candles.length > 0 && <p className="muted small">Loaded history {chartTime(candles[0].time, zone, true)} – {chartTime(candles.at(-1)!.time, zone, true)}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={!candles.length}>Go to date</button></div>
    </form>
  </Modal>;
}

export function QuickSettingsDialog({ workspace, patch, onClose, onFullSettings, onReset }: {
  workspace: Workspace; patch: (value: Partial<Workspace>) => void; onClose: () => void; onFullSettings: () => void; onReset: () => void;
}) {
  return <Modal title="Quick chart settings" onClose={onClose}><div className="form-body">
    <label className="checkbox-row"><span>Chart grid</span><input aria-label="Quick chart grid" type="checkbox" checked={workspace.showGrid} onChange={event => patch({ showGrid: event.target.checked })} /></label>
    <label className="checkbox-row"><span>Volume</span><input aria-label="Quick chart volume" type="checkbox" disabled={!!workspace.indicatorsLocked} checked={workspace.showVolume} onChange={event => patch({ showVolume: event.target.checked })} /></label>
    <label className="checkbox-row"><span>Show drawings</span><input aria-label="Quick show drawings" type="checkbox" checked={!workspace.drawingsHidden} onChange={event => patch({ drawingsHidden: !event.target.checked })} /></label>
    <label className="checkbox-row"><span>Show indicators</span><input aria-label="Quick show indicators" type="checkbox" checked={!workspace.indicatorsHidden} onChange={event => patch({ indicatorsHidden: !event.target.checked })} /></label>
    <label className="checkbox-row"><span>Dark theme</span><input aria-label="Quick dark theme" type="checkbox" checked={workspace.theme === 'dark'} onChange={event => patch({ theme: event.target.checked ? 'dark' : 'light' })} /></label>
    <label>Timezone<select aria-label="Quick chart timezone" value={workspace.timezone ?? 'UTC'} onChange={event => patch({ timezone: event.target.value as Workspace['timezone'] })}><option value="UTC">UTC</option><option value="Asia/Kolkata">UTC+5:30</option></select></label>
    <div className="modal-actions"><button className="secondary-button" onClick={() => { onReset(); onClose(); }}>Reset chart view</button><button className="primary-button" onClick={onFullSettings}>All chart settings</button></div>
  </div></Modal>;
}
