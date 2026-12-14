'use client';

import { useState } from 'react';
import { ChevronDown, Pause, Play, SkipForward, X } from 'lucide-react';
import { INTERVALS } from '@/lib/instruments';
import { intervalChoices } from '@/lib/timeframes';
import type { Interval } from '@/lib/types';
import { IconButton } from './ui';
import { ToolbarChoice } from './chart-controls';
import './replay-toolbar.css';

type Props = {
  playing: boolean; selecting: boolean; busy: boolean; atEnd: boolean;
  speed: number; interval: Interval; index: number; count: number; time: number | null; timezone: 'UTC' | 'Asia/Kolkata';
  onSelectBar: () => void; onPlay: () => void; onStep: () => void; onSpeed: (value: number) => void;
  onInterval: (value: Interval) => void; onPosition: (value: number) => void; onExit: () => void;
  onSelectDate: () => void; allowedIntervals?: Interval[]; provider?: string;
};

export function ReplayToolbar(props: Props) {
  const [showPosition, setShowPosition] = useState(false);
  const disabled = props.busy || props.selecting || props.atEnd;
  const choices = intervalChoices(props.interval, props.allowedIntervals, undefined, props.provider).filter(interval => !props.allowedIntervals || interval.value === props.interval || props.allowedIntervals.includes(interval.value));
  return <div className="replay-dock" role="toolbar" aria-label="Bar replay" data-testid="replay-toolbar">
    <div className="replay-dock-main">
      <div className="replay-action-group">
      <div className="replay-select-control"><button className={`replay-select-button ${props.selecting ? 'active' : ''}`} aria-label="Select replay starting bar" aria-pressed={props.selecting} disabled={props.busy} onClick={props.onSelectBar}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="3" y="3" width="3" height="18" rx=".5" /><path d="m14 7-5 5 5 5M9 12h12" /></svg><span>Select bar</span></button><ToolbarChoice label="Replay selection" className="replay-selection-options" value="chart" icon={<ChevronDown size={13} />} disabled={props.busy} actionMenu choices={[{ value: 'chart', label: 'Select bar on chart' }, { value: 'date', label: 'Select date…' }, { value: 'first', label: 'Jump to first bar' }, { value: 'position', label: showPosition ? 'Hide replay position' : 'Show replay position' }]} onChange={value => { if (value === 'chart' && !props.selecting) props.onSelectBar(); if (value === 'date') props.onSelectDate(); if (value === 'first') props.onPosition(0); if (value === 'position') setShowPosition(current => !current); }} /></div>
      <span className="replay-divider" />
      <IconButton icon={props.playing ? Pause : Play} label={props.playing ? 'Pause replay' : 'Play replay'} disabled={disabled} onClick={props.onPlay} />
      <IconButton icon={SkipForward} label="Step one candle" disabled={disabled} onClick={props.onStep} />
      <ToolbarChoice label="Replay speed" className="replay-choice" value={String(props.speed)} disabled={props.busy} choices={[.25, .5, 1, 2, 3, 5, 10].map(speed => ({ value: String(speed), label: speed + 'x' }))} onChange={value => props.onSpeed(Number(value))} />
      <ToolbarChoice label="Replay timeframe" className="replay-choice" value={props.interval} disabled={props.busy} choices={choices} onChange={value => props.onInterval(value as Interval)} />
      <span className="replay-divider" />
      <button className="replay-end-button" aria-label="Jump to end of replay" title="Jump to end of loaded history" disabled={disabled || !props.count} onClick={() => props.onPosition(props.count - 1)}><svg width="23" height="23" viewBox="0 0 26 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="m5 4 10 8-10 8V4ZM19 4v16M23 4v16" /></svg></button>
      </div>
      <span className="replay-status sr-only" role="status">{props.busy ? 'Loading history…' : props.selecting ? 'Click a bar to start replay' : props.atEnd ? 'End of loaded history' : props.playing ? 'Playing' : 'Paused'}</span>
      <IconButton icon={X} className="replay-exit" label="Exit replay" onClick={props.onExit} />
    </div>
    <div className={'replay-timeline ' + (showPosition ? 'is-visible' : 'is-hidden')}>
      <input aria-label="Replay position" type="range" min={0} max={Math.max(0, props.count - 1)} value={props.index} tabIndex={showPosition ? 0 : -1} disabled={props.busy || !props.count} onChange={event => props.onPosition(Number(event.target.value))} />
      <time dateTime={props.time === null ? undefined : new Date(props.time * 1000).toISOString()}>{props.time === null ? '—' : new Date(props.time * 1000).toLocaleString('en-GB', { timeZone: props.timezone, day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</time>
    </div>
  </div>;
}
