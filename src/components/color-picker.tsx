'use client';
// Themed color picker popover, ported from Charts.Web web/modules/colorPicker.js.
// Renders preset swatches, an SV gradient square, hue bar, opacity bar, hex input,
// eyedropper (Chromium), persistent favorites strip, and optional line-width /
// line-style slots. Promoted to the HTML Top Layer via popover="manual" so it
// never clips inside top-layer <dialog> modals.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Pipette, Star } from 'lucide-react';
import { clampOpacity, hexToRgb, rgbToHex, withAlpha } from '@/lib/indicator-style';

export type ColorPickerSlots = { opacity?: boolean; lineWidth?: boolean; lineType?: boolean };
export type ColorPickerPatch = { color: string; opacity?: number; lineWidth?: number; lineType?: string };
export type ColorPickerValue = { color: string; opacity?: number; lineWidth?: number; lineType?: string };

declare global {
  interface Window { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }
}
type EyeDropperApi = { open: () => Promise<{ sRGBHex: string }> };
function eyeDropperInstance(): EyeDropperApi | undefined {
  const Ctor = typeof window !== 'undefined' ? window.EyeDropper : undefined;
  return typeof Ctor === 'function' ? new Ctor() : undefined;
}

export const PICKER_LINE_TYPE_OPTIONS = [
  { value: 'line', label: 'Line' },
  { value: 'step', label: 'Step' },
  { value: 'histogram', label: 'Histogram' },
] as const;

const FALLBACK = '#2d6a9e';
const FAVORITES_STORAGE_KEY = 'fxcharts:color-favorites';

export const PRESET_PALETTE = [
  '#131722', '#787b86', '#f23645', '#ff9800', '#fdd835', '#089981', '#00bcd4', '#2962ff',
  '#8b5cf6', '#e91e63', '#ffffff', '#b2b5be', '#ef9a9a', '#ffcc80', '#80cbc4', '#90caf9',
] as const;

const DEFAULT_FAVORITES = ['#2962ff', '#089981', '#f23645', '#e5a529', '#8b5cf6', '#d9a126', '#9970d9', '#ffffff'];

function readStoredFavorites(fallback: string[]): string[] {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    const valid = parsed.map(item => String(item).toLowerCase()).filter(item => /^#[0-9a-f]{6}$/.test(item));
    return valid;
  } catch {
    return fallback;
  }
}

function writeStoredFavorites(list: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(list));
  } catch { /* ignore storage quota errors */ }
}

type Hsv = { h: number; s: number; v: number };

function rgbToHsv({ r, g, b }: { r: number; g: number; b: number }): Hsv {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToRgb({ h, s, v }: Hsv): { r: number; g: number; b: number } {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0, gp = 0, bp = 0;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return { r: Math.round((rp + m) * 255), g: Math.round((gp + m) * 255), b: Math.round((bp + m) * 255) };
}

export function ColorPickerPopover({ value, slots = {}, lineTypeOptions = PICKER_LINE_TYPE_OPTIONS, onChange, onClose, anchorRef, favorites, onFavoritesChange }: {
  value: ColorPickerValue;
  slots?: ColorPickerSlots;
  lineTypeOptions?: readonly { value: string; label: string }[];
  onChange: (patch: ColorPickerPatch) => void;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  favorites?: string[];
  onFavoritesChange?: (favorites: string[]) => void;
}) {
  const normalizedColor = rgbToHex(hexToRgb(value.color || FALLBACK) ?? { r: 45, g: 106, b: 158 });
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(hexToRgb(normalizedColor) ?? { r: 45, g: 106, b: 158 }));
  const [hex, setHex] = useState(normalizedColor);
  const popoverRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ target: 'sv' | 'hue' | 'opacity' } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [favoritesList, setFavoritesList] = useState<string[]>(() => favorites ?? readStoredFavorites(DEFAULT_FAVORITES));
  const eyeDropper = !!eyeDropperInstance();
  const titleId = useId();

  useEffect(() => {
    setHex(normalizedColor);
    setHsv(prev => rgbToHex(hsvToRgb(prev)).toLowerCase() === normalizedColor.toLowerCase() ? prev : rgbToHsv(hexToRgb(normalizedColor) ?? { r: 45, g: 106, b: 158 }));
  }, [normalizedColor]);

  // Promote into HTML Top Layer (above <dialog> showModal()) and anchor to swatch.
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    try {
      if (typeof el.showPopover === 'function' && !el.matches(':popover-open')) el.showPopover();
    } catch { /* fallback to fixed positioning if Popover API unsupported */ }
    const position = () => {
      const anchor = anchorRef.current;
      if (!anchor || !popoverRef.current) return;
      const r = anchor.getBoundingClientRect();
      const bounds = popoverRef.current.getBoundingClientRect();
      const w = bounds.width || 244;
      const h = bounds.height || 360;
      let left = r.left;
      if (left + w > window.innerWidth - 8) left = Math.max(8, window.innerWidth - w - 8);
      if (left < 8) left = 8;
      let top = r.bottom + 6;
      if (top + h > window.innerHeight - 8 && r.top > window.innerHeight - r.bottom) {
        top = Math.max(8, r.top - h - 6);
      } else if (top + h > window.innerHeight - 8) {
        top = Math.max(8, window.innerHeight - h - 8);
      }
      popoverRef.current.style.left = `${Math.round(left)}px`;
      popoverRef.current.style.top = `${Math.round(top)}px`;
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [anchorRef]);

  const emit = useCallback((hsvNext: Hsv, nextOpacity = value.opacity, extra?: Partial<ColorPickerPatch>) => {
    setHsv(hsvNext);
    const rgb = hsvToRgb(hsvNext);
    const nextHex = rgbToHex(rgb);
    setHex(nextHex);
    onChange({
      color: nextHex,
      opacity: slots.opacity ? (clampOpacity(nextOpacity) ?? 1) : undefined,
      lineWidth: slots.lineWidth ? value.lineWidth ?? 1 : undefined,
      lineType: slots.lineType ? value.lineType ?? 'line' : undefined,
      ...extra,
    });
  }, [onChange, slots.opacity, slots.lineWidth, slots.lineType, value.opacity, value.lineWidth, value.lineType]);

  const updateFromPointer = useCallback((target: 'sv' | 'hue' | 'opacity', clientX: number, clientY: number) => {
    const host = target === 'hue'
      ? popoverRef.current?.querySelector<HTMLElement>('.color-picker-hue')
      : target === 'opacity'
        ? popoverRef.current?.querySelector<HTMLElement>('.color-picker-opacity')
        : popoverRef.current?.querySelector<HTMLElement>('.color-picker-sv');
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    if (target === 'sv') emit({ ...hsv, s: x, v: 1 - y });
    else if (target === 'hue') emit({ ...hsv, h: x * 360 });
    else emit(hsv, Math.round(x * 100) / 100);
  }, [hsv, emit]);

  // Close on outside mousedown or Escape key.
  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, anchorRef]);

  // Window-level drag handlers while a slider is being dragged.
  useEffect(() => {
    if (!dragging) return;
    const move = (event: MouseEvent) => {
      if (dragRef.current) updateFromPointer(dragRef.current.target, event.clientX, event.clientY);
    };
    const up = () => { dragRef.current = null; setDragging(false); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
  }, [dragging, updateFromPointer]);

  const startDrag = (target: 'sv' | 'hue' | 'opacity') => (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { target };
    updateFromPointer(target, event.clientX, event.clientY);
    setDragging(true);
  };

  const commitHex = (text: string) => {
    const formatted = text.startsWith('#') || !text ? text : '#' + text;
    setHex(formatted);
    const rgb = hexToRgb(formatted);
    if (!rgb) return;
    emit(rgbToHsv(rgb));
  };

  const applySwatch = (swatchHex: string) => {
    const rgb = hexToRgb(swatchHex);
    if (rgb) emit(rgbToHsv(rgb));
  };

  const updateFavorites = (next: string[]) => {
    setFavoritesList(next);
    if (!favorites) writeStoredFavorites(next);
    onFavoritesChange?.(next);
  };

  const saveFavorite = () => {
    const lower = normalizedColor.toLowerCase();
    if (favoritesList.includes(lower)) return;
    updateFavorites([...favoritesList, lower]);
  };

  const removeFavorite = (hexToRemove: string, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    updateFavorites(favoritesList.filter(item => item !== hexToRemove.toLowerCase()));
  };

  const pickWithEyedropper = async () => {
    const dropper = eyeDropperInstance();
    if (!dropper) return;
    try {
      const result = await dropper.open();
      const hexPick = String(result.sRGBHex ?? '').slice(0, 7).toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(hexPick)) applySwatch(hexPick);
    } catch { /* cancelled */ }
  };

  const hueColor = rgbToHex(hsvToRgb({ h: hsv.h, s: 1, v: 1 }));
  const opacity = clampOpacity(value.opacity) ?? 1;
  const isFavorite = favoritesList.includes(normalizedColor.toLowerCase());

  return <div ref={popoverRef} popover="manual" className="color-picker" data-testid="color-picker-popover" role="dialog" aria-label="Color picker" aria-labelledby={titleId} onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
    <div className="color-picker-presets" aria-label="Preset colors">
      {PRESET_PALETTE.map(preset => (
        <button
          key={preset}
          type="button"
          className={'color-picker-fav-swatch' + (preset.toLowerCase() === normalizedColor.toLowerCase() ? ' active' : '')}
          data-hex={preset}
          title={preset}
          aria-label={'Select color ' + preset}
          style={{ background: preset }}
          onClick={() => applySwatch(preset)}
        />
      ))}
    </div>
    <div className="color-picker-sv" data-testid="color-picker-sv" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hueColor})` }} onMouseDown={startDrag('sv')}>
      <span className="color-picker-sv-cursor" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
    </div>
    <div className="color-picker-hue-row">
      <div className="color-picker-hue" data-testid="color-picker-hue" style={{ background: 'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)' }} onMouseDown={startDrag('hue')}>
        <span className="color-picker-hue-cursor" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
    </div>
    <div className="color-picker-preview">
      <span className="color-picker-preview-fill" style={{ background: withAlpha(normalizedColor, opacity) }} />
      <span id={titleId} className="color-picker-rgb">{(() => { const rgb = hexToRgb(normalizedColor); return rgb ? `RGB ${rgb.r}, ${rgb.g}, ${rgb.b}` : 'Color'; })()}</span>
    </div>
    <div className="color-picker-hex">
      <label htmlFor={titleId + '-hex'}>Hex</label>
      <input id={titleId + '-hex'} aria-label="Hex color" type="text" maxLength={7} value={hex} onChange={event => commitHex(event.target.value)} />
    </div>
    <div className="color-picker-actions">
      {eyeDropper && <button type="button" className="color-picker-action" title="Pick color from screen" aria-label="Pick color from screen" onClick={pickWithEyedropper}><Pipette size={16} /></button>}
      <button type="button" className={'color-picker-action' + (isFavorite ? ' active' : '')} title={isFavorite ? 'Already saved as favorite' : 'Save current as favorite'} aria-label={isFavorite ? 'Already saved as favorite' : 'Save current as favorite'} onClick={saveFavorite}><Star size={16} /></button>
    </div>
    {(slots.opacity || slots.lineWidth || slots.lineType) && <div className="color-picker-slots">
      {slots.opacity && <div className="color-picker-row" data-row="opacity">
        <span className="color-picker-row-label">Opacity</span>
        <div className="color-picker-opacity" data-testid="color-picker-opacity" style={{ background: `linear-gradient(to right, transparent, ${normalizedColor})` }} onMouseDown={startDrag('opacity')}>
          <span className="color-picker-opacity-cursor" style={{ left: `${opacity * 100}%` }} />
        </div>
        <span className="color-picker-opacity-value">{Math.round(opacity * 100)}%</span>
      </div>}
      {slots.lineWidth && <div className="color-picker-row" data-row="lineWidth">
        <span className="color-picker-row-label">Thickness</span>
        <div className="color-picker-thickness" role="group" aria-label="Line thickness">
          {[1, 2, 3, 4].map(w => (
            <button
              key={w}
              type="button"
              className={'color-picker-thickness-btn' + ((value.lineWidth ?? 1) === w ? ' active' : '')}
              aria-label={`${w}px line width`}
              aria-pressed={(value.lineWidth ?? 1) === w}
              onClick={() => onChange({ color: normalizedColor, opacity: slots.opacity ? opacity : undefined, lineWidth: w, lineType: slots.lineType ? value.lineType ?? 'line' : undefined })}
            >
              <span style={{ height: `${w}px` }} />
            </button>
          ))}
        </div>
      </div>}
      {slots.lineType && <div className="color-picker-row" data-row="lineType">
        <span className="color-picker-row-label">Line style</span>
        <select aria-label="Line style" value={value.lineType ?? 'line'} onChange={event => onChange({ color: normalizedColor, opacity: slots.opacity ? opacity : undefined, lineWidth: slots.lineWidth ? value.lineWidth ?? 1 : undefined, lineType: event.target.value })}>
          {lineTypeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>}
    </div>}
    {favoritesList.length > 0 && <div className="color-picker-favorites">
      <span className="color-picker-favorites-label">Favorites</span>
      <div className="color-picker-fav-list">
        {favoritesList.map(favorite => (
          <button key={favorite} type="button" className={'color-picker-fav-swatch' + (favorite === normalizedColor.toLowerCase() ? ' active' : '')} data-hex={favorite} title={favorite} aria-label={'Use favorite ' + favorite} style={{ background: favorite }} onClick={() => applySwatch(favorite)}>
            <span className="color-picker-fav-remove" title="Remove favorite" onClick={e => removeFavorite(favorite, e)}>&times;</span>
          </button>
        ))}
      </div>
    </div>}
  </div>;
}

export function ColorSwatch({ value, slots, lineTypeOptions, onChange, favorites, onFavoritesChange, disabled = false, ariaLabel = 'Pick color' }: {
  value: ColorPickerValue;
  slots?: ColorPickerSlots;
  lineTypeOptions?: readonly { value: string; label: string }[];
  onChange: (patch: ColorPickerPatch) => void;
  favorites?: string[];
  onFavoritesChange?: (favorites: string[]) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button ref={buttonRef} type="button" className="indicator-style-swatch" data-testid="color-swatch" aria-label={ariaLabel} aria-expanded={open} title="Pick color" disabled={disabled} style={{ ['--swatch-color' as string]: withAlpha(value.color, value.opacity) }} onClick={event => { event.preventDefault(); event.stopPropagation(); setOpen(previous => !previous); }} />
    {open && <ColorPickerPopover value={value} slots={slots} lineTypeOptions={lineTypeOptions} onChange={onChange} onClose={() => setOpen(false)} anchorRef={buttonRef} favorites={favorites} onFavoritesChange={onFavoritesChange} />}
  </>;
}
