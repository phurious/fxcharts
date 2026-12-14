'use client';
// Indicator settings dialog with Inputs + Style tabs, ported from Charts.Web
// indicators.js _openSettings/_styleTabHtml. Style tab: one row per Pine plot
// (color / opacity / line type / line width swatches) plus a Legend Chip Color
// row collected under the synthetic "__chip" key. Technical built-ins get a
// single color row collected under their legend key.
import { useMemo, useState } from 'react';
import { INDICATOR_INFO } from '@/lib/instruments';
import { DEFAULT_INDICATOR_SETTINGS, parseIndicatorSettings, resolveIndicatorSettings } from '@/lib/indicator-settings';
import { CHIP_KEY, parseIndicatorStyle, splitHexAlpha, type IndicatorStyleMap, type PlotStyleOverride } from '@/lib/indicator-style';
import type { CustomScriptInput, CustomScriptInputValue, CustomScriptInstance, CustomScriptPlot, CustomScriptResult, IndicatorInputs, TechnicalIndicator } from '@/lib/types';
import { ColorSwatch, type ColorPickerPatch } from './color-picker';
import { CustomScriptInputControl } from './customScript-inputs';
import { FIELD_LABELS } from './indicator-settings';
import { Modal } from './modal';

type StyleRow = { pid: string; title: string; style: Partial<PlotStyleOverride>; auto: boolean };

// Plots eligible for style rows: backgrounds/barcolors/fills/hlines are either
// chart-wide paint or separate price lines — no per-row swatch (Charts.Web skips
// hline/fill rows too; hline colors live in plot.color from the script).
function styleablePlots(plots: CustomScriptPlot[]): CustomScriptPlot[] {
  return plots.filter(plot => !['hline', 'fill', 'background', 'barcolor'].includes(plot.style));
}

const LINE_TYPE_BY_PLOT_STYLE: Record<string, 'line' | 'step' | 'histogram'> = {
  line: 'line', linebr: 'line', stepline: 'step', steplinebr: 'step', stepline_diamond: 'step',
  histogram: 'histogram', columns: 'histogram', bar: 'histogram',
};

function defaultLineType(plot: CustomScriptPlot): 'line' | 'step' | 'histogram' {
  return LINE_TYPE_BY_PLOT_STYLE[plot.style] ?? 'line';
}

function StyleRowItem({ row, onChange }: { row: StyleRow; onChange: (patch: Partial<PlotStyleOverride>) => void }) {
  const hasType = !row.auto || row.style.color != null;
  return <div className="indicator-style-row" data-pid={row.pid}>
    <span className="indicator-style-title">{row.title}</span>
    <ColorSwatch
      ariaLabel={'Pick ' + row.title + ' color'}
      value={{ color: row.style.color ?? '#2d6a9e', opacity: row.style.opacity ?? 1, lineWidth: row.style.lineWidth ?? 1, lineType: row.style.lineType ?? 'line' }}
      slots={{ opacity: true, lineWidth: true, lineType: true }}
      onChange={(patch: ColorPickerPatch) => onChange({ color: patch.color, opacity: patch.opacity, lineWidth: patch.lineWidth, lineType: patch.lineType as PlotStyleOverride['lineType'] })}
    />
    {!hasType && <small className="muted">Auto color</small>}
  </div>;
}

export function IndicatorStyleDialog({ instance, result, onSave, onClose }: {
  instance: CustomScriptInstance;
  result: CustomScriptResult | null;
  onSave: (patch: { inputs?: Record<string, CustomScriptInputValue>; style?: IndicatorStyleMap; color?: string }) => void;
  onClose: () => void;
}) {
  const style = useMemo(() => parseIndicatorStyle(instance.style) ?? {}, [instance.style]);
  const [inputs, setInputs] = useState<Record<string, CustomScriptInputValue>>({ ...Object.fromEntries((result?.inputs ?? []).map(input => [input.id, input.defval])), ...instance.inputs });
  const [rows, setRows] = useState<StyleRow[]>(() => {
    const plots = styleablePlots(result?.plots ?? []);
    const rows: StyleRow[] = plots.map(plot => ({
      pid: plot.id,
      title: plot.title || plot.id,
      auto: style[plot.id]?.color == null,
      style: {
        color: style[plot.id]?.color ?? plot.color?.slice(0, 7),
        opacity: style[plot.id]?.opacity ?? 1,
        lineType: style[plot.id]?.lineType ?? defaultLineType(plot),
        lineWidth: style[plot.id]?.lineWidth ?? plot.width ?? 1,
      },
    }));
    const chipSeed = style[CHIP_KEY]?.color ?? instance.color ?? plots[0]?.color?.slice(0, 7);
    if (result) rows.push({ pid: CHIP_KEY, title: 'Chip Color', auto: false, style: { color: chipSeed?.slice(0, 7) ?? '#2d6a9e', opacity: 1 } });
    return rows;
  });
  const [tab, setTab] = useState<'inputs' | 'style'>((result?.inputs ?? []).length ? 'inputs' : 'style');

  const patchRow = (pid: string, patch: Partial<PlotStyleOverride>) => setRows(previous => previous.map(row => row.pid === pid ? { ...row, style: { ...row.style, ...patch } } : row));

  const collectStyle = (): IndicatorStyleMap => Object.fromEntries(rows.map(row => [row.pid, {
    ...(row.style.color ? { color: row.style.color } : {}),
    ...(row.style.opacity != null ? { opacity: row.style.opacity } : {}),
    ...(row.style.lineType ? { lineType: row.style.lineType } : {}),
    ...(row.style.lineWidth != null ? { lineWidth: row.style.lineWidth } : {}),
  }]));

  const plots = styleablePlots(result?.plots ?? []);
  const schema: CustomScriptInput[] = result?.inputs ?? [];
  const groups = [...new Set(schema.map(input => input.group ?? ''))];

  return <Modal title={(result?.title ?? instance.name) + ' settings'} onClose={onClose}>
    <form className="form-body customScript-input-form" onSubmit={event => {
      event.preventDefault();
      const styleMap = collectStyle();
      const chip = styleMap[CHIP_KEY]?.color;
      onSave({ inputs, style: styleMap, ...(chip ? { color: chip } : {}) });
      onClose();
    }}>
      {(schema.length > 0 || plots.length > 0) && <div className="indicator-settings-tabs">
        {schema.length > 0 && <button type="button" className={tab === 'inputs' ? 'active' : ''} onClick={() => setTab('inputs')}>Inputs</button>}
        {(schema.length > 0 || plots.length > 0) && <button type="button" className={tab === 'style' ? 'active' : ''} onClick={() => setTab('style')}>Style</button>}
      </div>}
      {tab === 'inputs' && <div className="indicator-settings-pane">
        {groups.map(group => <fieldset key={group} className="customScript-input-group">{group && <legend>{group}</legend>}{schema.filter(input => (input.group ?? '') === group).map(input => <label key={input.id} className={input.type === 'bool' ? 'checkbox-row' : ''}><span title={input.tooltip}>{input.name}</span><CustomScriptInputControl input={input} value={inputs[input.id] ?? input.defval} onChange={value => setInputs(previous => ({ ...previous, [input.id]: value }))} /></label>)}</fieldset>)}
        {!schema.length && <p className="muted">This script has no configurable inputs.</p>}
      </div>}
      {tab === 'style' && <div className="indicator-settings-pane">
        {rows.map(row => <StyleRowItem key={row.pid} row={row} onChange={patch => patchRow(row.pid, patch)} />)}
        {rows.some(row => row.pid === CHIP_KEY) && <div className="indicator-style-section">
          <div className="indicator-style-head">Legend Chip Color</div>
        </div>}
      </div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button">Apply</button></div>
    </form>
  </Modal>;
}


export function TechnicalIndicatorStyleDialog({ indicator, value, style, onSave, onClose, locked = false }: {
  indicator: TechnicalIndicator;
  value?: IndicatorInputs;
  style?: IndicatorStyleMap;
  onSave: (patch: { inputs?: IndicatorInputs; style?: IndicatorStyleMap }) => void;
  onClose: () => void;
  locked?: boolean;
}) {
  const initial = resolveIndicatorSettings(value)[indicator];
  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial).map(([key, number]) => [key, String(number)])));
  const [color, setColor] = useState<string>(style?.[indicator]?.color ?? INDICATOR_INFO[indicator].color);
  const [opacity, setOpacity] = useState<number>(style?.[indicator]?.opacity ?? 1);
  const [error, setError] = useState<string | null>(null);
  return <Modal title={`${indicator} settings`} onClose={onClose}>
    <form className="form-body indicator-settings-form" noValidate onSubmit={event => {
      event.preventDefault();
      if (locked) return;
      try {
        const inputs = Object.fromEntries(Object.entries(fields).map(([key, text]) => [key, text.trim() ? Number(text) : NaN]));
        onSave({ inputs: parseIndicatorSettings({ ...value, [indicator]: inputs }), style: { [indicator]: { color, opacity } } });
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Invalid indicator inputs');
        event.currentTarget.querySelector<HTMLInputElement>('input')?.focus();
      }
    }}>
      <p className="muted">{INDICATOR_INFO[indicator].name}</p>
      <div className="indicator-style-row"><span className="indicator-style-title">Color</span><ColorSwatch ariaLabel={`Pick ${indicator} color`} value={{ color, opacity }} slots={{ opacity: true }} onChange={patch => { setColor(patch.color); setOpacity(patch.opacity ?? 1); }} /></div>
      {Object.entries(fields).map(([key, text], index) => <label key={key}>{FIELD_LABELS[key]}<input autoFocus={index === 0 && !locked} aria-label={`${indicator} ${FIELD_LABELS[key]}`} aria-invalid={!!error} aria-describedby={error ? 'indicator-input-error' : undefined} type="number" inputMode={key === 'multiplier' ? 'decimal' : 'numeric'} min={key === 'multiplier' ? .01 : 1} max={key === 'multiplier' ? 10 : 500} step={key === 'multiplier' ? .1 : 1} value={text} disabled={locked} onChange={event => { setFields(previous => ({ ...previous, [key]: event.target.value })); setError(null); }} /></label>)}
      {error && <p id="indicator-input-error" className="form-error" role="alert">{error}</p>}
      {locked && <p className="muted">Unlock indicators to edit these inputs.</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" disabled={locked} onClick={() => { setFields(Object.fromEntries(Object.entries(DEFAULT_INDICATOR_SETTINGS[indicator]).map(([key, number]) => [key, String(number)]))); setError(null); }}>Reset defaults</button><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={locked}>Apply</button></div>
    </form>
  </Modal>;
}

export { splitHexAlpha };
