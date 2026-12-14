'use client';
// Indicator settings dialog with Inputs + Style tabs, ported from Charts.Web
// indicators.js _openSettings / _styleTabHtml.
// Style tab exposes:
//   1. Legend Chip Color swatch (__chip)
//   2. Grouped Pine input.color rows (so drawing-based indicators like Auto
//      Trendline, SuperTrend, Sessions, etc. recolor via themed ColorSwatch)
//   3. One themed ColorSwatch row per styleable Pine plot (color, opacity,
//      line thickness, and line style) while preserving per-bar auto colors
//      until explicitly overridden.
import { useMemo, useState } from 'react';
import { INDICATOR_INFO } from '@/lib/instruments';
import { DEFAULT_INDICATOR_SETTINGS, parseIndicatorSettings, resolveIndicatorSettings } from '@/lib/indicator-settings';
import { CHIP_KEY, DEFAULT_INDICATOR_COLOR, joinHexAlpha, parseIndicatorStyle, splitHexAlpha, type IndicatorStyleMap, type PlotStyleOverride } from '@/lib/indicator-style';
import type { CustomScriptInput, CustomScriptInputValue, CustomScriptInstance, CustomScriptPlot, CustomScriptResult, IndicatorInputs, TechnicalIndicator } from '@/lib/types';
import { ColorSwatch, type ColorPickerPatch, type ColorPickerSlots } from './color-picker';
import { CustomScriptInputControl } from './customScript-inputs';
import { FIELD_LABELS } from './indicator-settings';
import { Modal } from './modal';

type StyleRow = {
  pid: string;
  title: string;
  style: Partial<PlotStyleOverride>;
  auto: boolean;
  slots: ColorPickerSlots;
};

function styleablePlots(plots: CustomScriptPlot[]): CustomScriptPlot[] {
  return plots.filter(plot => !['fill', 'background', 'barcolor'].includes(plot.style));
}

function plotSlots(plot: CustomScriptPlot): ColorPickerSlots {
  if (['shape', 'char', 'circles', 'cross', 'candle', 'hline'].includes(plot.style)) {
    return { opacity: true, lineWidth: plot.style === 'hline' };
  }
  return { opacity: true, lineWidth: true, lineType: true };
}

const LINE_TYPE_BY_PLOT_STYLE: Record<string, 'line' | 'step' | 'histogram'> = {
  line: 'line', linebr: 'line', stepline: 'step', steplinebr: 'step', stepline_diamond: 'step',
  histogram: 'histogram', columns: 'histogram', bar: 'histogram',
};

function defaultLineType(plot: CustomScriptPlot): 'line' | 'step' | 'histogram' {
  return LINE_TYPE_BY_PLOT_STYLE[plot.style] ?? 'line';
}

function cleanColorInputTitle(input: CustomScriptInput): string {
  const cleaned = String(input.name || '').replace(/^[\s,]+/, '').trim();
  return cleaned || input.id;
}

function StyleRowItem({ row, onChange }: { row: StyleRow; onChange: (patch: Partial<PlotStyleOverride>, pickedColor: boolean) => void }) {
  return <div className="indicator-style-row" data-pid={row.pid}>
    <span className="indicator-style-title">
      {row.title}
      {row.auto && <small className="muted indicator-auto-tag"> (Auto)</small>}
    </span>
    <ColorSwatch
      ariaLabel={'Pick ' + row.title + ' color'}
      value={{
        color: row.style.color ?? DEFAULT_INDICATOR_COLOR,
        opacity: row.style.opacity ?? 1,
        lineWidth: row.style.lineWidth ?? 1,
        lineType: row.style.lineType ?? 'line',
      }}
      slots={row.slots}
      onChange={(patch: ColorPickerPatch) => onChange({
        color: patch.color,
        opacity: patch.opacity,
        lineWidth: patch.lineWidth,
        lineType: patch.lineType as PlotStyleOverride['lineType'],
      }, true)}
    />
  </div>;
}

export function IndicatorStyleDialog({ instance, result, onSave, onClose, initialTab }: {
  instance: CustomScriptInstance;
  result: CustomScriptResult | null;
  onSave: (patch: { inputs?: Record<string, CustomScriptInputValue>; style?: IndicatorStyleMap; color?: string }) => void;
  onClose: () => void;
  initialTab?: 'inputs' | 'style';
}) {
  const savedStyle = useMemo(() => parseIndicatorStyle(instance.style) ?? {}, [instance.style]);
  const fullSchema: CustomScriptInput[] = result?.inputs ?? [];
  const visibleNonColorInputs = useMemo(
    () => fullSchema.filter(input => input.display !== 'none' && input.type !== 'color'),
    [fullSchema],
  );
  const visibleColorInputs = useMemo(
    () => fullSchema.filter(input => input.display !== 'none' && input.type === 'color'),
    [fullSchema],
  );
  const plots = useMemo(() => styleablePlots(result?.plots ?? []), [result?.plots]);

  const [inputs, setInputs] = useState<Record<string, CustomScriptInputValue>>(() => ({
    ...Object.fromEntries(fullSchema.map(input => [input.id, input.defval])),
    ...instance.inputs,
  }));

  const buildPlotRows = (styleSource: IndicatorStyleMap): StyleRow[] => plots.map(plot => {
    const parsedSeed = splitHexAlpha(styleSource[plot.id]?.color ?? plot.color ?? DEFAULT_INDICATOR_COLOR);
    const isAuto = Boolean(plot.autoColor) && styleSource[plot.id]?.color == null;
    return {
      pid: plot.id,
      title: plot.title || plot.id,
      auto: isAuto,
      slots: plotSlots(plot),
      style: {
        color: parsedSeed.color,
        opacity: styleSource[plot.id]?.opacity ?? parsedSeed.opacity,
        lineType: styleSource[plot.id]?.lineType ?? defaultLineType(plot),
        lineWidth: styleSource[plot.id]?.lineWidth ?? plot.width ?? 1,
      },
    };
  });

  const [rows, setRows] = useState<StyleRow[]>(() => buildPlotRows(savedStyle));
  const initialChipHex = splitHexAlpha(
    savedStyle[CHIP_KEY]?.color ?? instance.color ?? plots[0]?.color ?? visibleColorInputs[0]?.defval ?? DEFAULT_INDICATOR_COLOR,
  ).color;
  const [chipHex, setChipHex] = useState<string>(initialChipHex);
  const [chipTouched, setChipTouched] = useState<boolean>(() => Boolean(savedStyle[CHIP_KEY]?.color || instance.color));

  const [tab, setTab] = useState<'inputs' | 'style'>(
    () => initialTab ?? (visibleNonColorInputs.length > 0 ? 'inputs' : 'style'),
  );

  const patchRow = (pid: string, patch: Partial<PlotStyleOverride>, pickedColor: boolean) =>
    setRows(previous => previous.map(row => row.pid === pid ? { ...row, auto: pickedColor ? false : row.auto, style: { ...row.style, ...patch } } : row));

  const collectStyle = (): IndicatorStyleMap => {
    const entries: [string, PlotStyleOverride][] = [];
    for (const row of rows) {
      const item: PlotStyleOverride = {
        ...(!row.auto && row.style.color ? { color: row.style.color } : {}),
        ...(row.style.opacity != null ? { opacity: row.style.opacity } : {}),
        ...(row.slots.lineType && row.style.lineType ? { lineType: row.style.lineType } : {}),
        ...(row.slots.lineWidth && row.style.lineWidth != null ? { lineWidth: row.style.lineWidth } : {}),
      };
      if (Object.keys(item).length) entries.push([row.pid, item]);
    }
    if (chipTouched && chipHex) {
      entries.push([CHIP_KEY, { color: chipHex }]);
    }
    return Object.fromEntries(entries);
  };

  const resetDefaults = () => {
    setInputs(Object.fromEntries(fullSchema.map(input => [input.id, input.defval])));
    setRows(buildPlotRows({}));
    setChipHex(splitHexAlpha(plots[0]?.color ?? visibleColorInputs[0]?.defval ?? DEFAULT_INDICATOR_COLOR).color);
    setChipTouched(false);
  };

  const inputGroups = [...new Set(visibleNonColorInputs.map(input => input.group ?? ''))];
  const colorGroups = [...new Set(visibleColorInputs.map(input => input.group ?? ''))];

  return <Modal title={(result?.title ?? instance.name) + ' settings'} onClose={onClose}>
    <form className="form-body customScript-input-form" onSubmit={event => {
      event.preventDefault();
      const styleMap = collectStyle();
      const chip = styleMap[CHIP_KEY]?.color;
      onSave({ inputs, style: Object.keys(styleMap).length ? styleMap : undefined, ...(chip ? { color: chip } : {}) });
      onClose();
    }}>
      <div className="indicator-settings-tabs" role="tablist" aria-label="Indicator settings sections">
        {visibleNonColorInputs.length > 0 && (
          <button type="button" role="tab" aria-selected={tab === 'inputs'} className={tab === 'inputs' ? 'active' : ''} onClick={() => setTab('inputs')}>
            Inputs
          </button>
        )}
        <button type="button" role="tab" aria-selected={tab === 'style'} className={tab === 'style' ? 'active' : ''} onClick={() => setTab('style')}>
          Style
        </button>
      </div>

      {tab === 'inputs' && visibleNonColorInputs.length > 0 && <div className="indicator-settings-pane" role="tabpanel">
        {inputGroups.map(group => (
          <fieldset key={group} className="customScript-input-group">
            {group && <legend>{group}</legend>}
            {visibleNonColorInputs.filter(input => (input.group ?? '') === group).map(input => (
              <label key={input.id} className={input.type === 'bool' ? 'checkbox-row' : ''}>
                <span title={input.tooltip}>{input.name}</span>
                <CustomScriptInputControl input={input} value={inputs[input.id] ?? input.defval} onChange={value => setInputs(previous => ({ ...previous, [input.id]: value }))} />
              </label>
            ))}
          </fieldset>
        ))}
      </div>}

      {tab === 'style' && <div className="indicator-settings-pane" role="tabpanel">
        {rows.length > 0 && (
          <div className="indicator-style-section indicator-style-section--first">
            <div className="indicator-style-head">Plots</div>
            {rows.map(row => <StyleRowItem key={row.pid} row={row} onChange={(patch, pickedColor) => patchRow(row.pid, patch, pickedColor)} />)}
          </div>
        )}

        {colorGroups.map((group, groupIndex) => (
          <div key={group || 'colors'} className={'indicator-style-section' + (rows.length === 0 && groupIndex === 0 ? ' indicator-style-section--first' : '')}>
            <div className="indicator-style-head">{group || 'Colors'}</div>
            {visibleColorInputs.filter(input => (input.group ?? '') === group).map(input => {
              const parsed = splitHexAlpha(inputs[input.id] ?? input.defval);
              const title = cleanColorInputTitle(input);
              return (
                <div key={input.id} className="indicator-style-row" data-cinput={input.id}>
                  <span className="indicator-style-title" title={input.tooltip}>{title}</span>
                  <ColorSwatch
                    ariaLabel={'Pick ' + title + ' color'}
                    value={{ color: parsed.color, opacity: parsed.opacity }}
                    slots={{ opacity: true }}
                    onChange={patch => {
                      const encoded = joinHexAlpha(patch.color, patch.opacity ?? parsed.opacity);
                      if (encoded) setInputs(previous => ({ ...previous, [input.id]: encoded }));
                    }}
                  />
                </div>
              );
            })}
          </div>
        ))}

        <div className={'indicator-style-section' + (rows.length === 0 && colorGroups.length === 0 ? ' indicator-style-section--first' : '')}>
          <div className="indicator-style-head">Legend Chip Color</div>
          <div className="indicator-style-row" data-pid={CHIP_KEY}>
            <span className="indicator-style-title">Chip Color</span>
            <ColorSwatch
              ariaLabel="Pick Chip Color"
              value={{ color: chipHex }}
              slots={{}}
              onChange={patch => {
                setChipHex(patch.color);
                setChipTouched(true);
              }}
            />
          </div>
        </div>
      </div>}

      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={resetDefaults}>Reset defaults</button>
        <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button">Apply</button>
      </div>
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
  const [lineWidth, setLineWidth] = useState<number>(style?.[indicator]?.lineWidth ?? 1);
  const [error, setError] = useState<string | null>(null);
  return <Modal title={`${indicator} settings`} onClose={onClose}>
    <form className="form-body indicator-settings-form" noValidate onSubmit={event => {
      event.preventDefault();
      if (locked) return;
      try {
        const inputs = Object.fromEntries(Object.entries(fields).map(([key, text]) => [key, text.trim() ? Number(text) : NaN]));
        onSave({ inputs: parseIndicatorSettings({ ...value, [indicator]: inputs }), style: { [indicator]: { color, opacity, lineWidth } } });
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Invalid indicator inputs');
        event.currentTarget.querySelector<HTMLInputElement>('input')?.focus();
      }
    }}>
      <p className="muted">{INDICATOR_INFO[indicator].name}</p>
      <div className="indicator-style-row">
        <span className="indicator-style-title">Color &amp; style</span>
        <ColorSwatch
          ariaLabel={`Pick ${indicator} color`}
          disabled={locked}
          value={{ color, opacity, lineWidth }}
          slots={{ opacity: true, lineWidth: true }}
          onChange={patch => {
            setColor(patch.color);
            setOpacity(patch.opacity ?? 1);
            if (patch.lineWidth != null) setLineWidth(patch.lineWidth);
          }}
        />
      </div>
      {Object.entries(fields).map(([key, text], index) => (
        <label key={key}>
          {FIELD_LABELS[key]}
          <input
            autoFocus={index === 0 && !locked}
            aria-label={`${indicator} ${FIELD_LABELS[key]}`}
            aria-invalid={!!error}
            aria-describedby={error ? 'indicator-input-error' : undefined}
            type="number"
            inputMode={key === 'multiplier' ? 'decimal' : 'numeric'}
            min={key === 'multiplier' ? .01 : 1}
            max={key === 'multiplier' ? 10 : 500}
            step={key === 'multiplier' ? .1 : 1}
            value={text}
            disabled={locked}
            onChange={event => { setFields(previous => ({ ...previous, [key]: event.target.value })); setError(null); }}
          />
        </label>
      ))}
      {error && <p id="indicator-input-error" className="form-error" role="alert">{error}</p>}
      {locked && <p className="muted">Unlock indicators to edit these inputs.</p>}
      <div className="modal-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={locked}
          onClick={() => {
            setFields(Object.fromEntries(Object.entries(DEFAULT_INDICATOR_SETTINGS[indicator]).map(([key, number]) => [key, String(number)])));
            setColor(INDICATOR_INFO[indicator].color);
            setOpacity(1);
            setLineWidth(1);
            setError(null);
          }}
        >
          Reset defaults
        </button>
        <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button" disabled={locked}>Apply</button>
      </div>
    </form>
  </Modal>;
}

export { splitHexAlpha };
