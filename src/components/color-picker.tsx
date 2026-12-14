'use client';
// Themed color picker popover, ported from Charts.Web web/modules/colorPicker.js.
// Renders an SV square, hue bar, hex input, eyedropper (Chromium), favorites
// strip and optional opacity/line-width/line-style slots. Anchored below the
// swatch that opened it; closes on outside mousedown.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pipette, Star } from 'lucide-react';
import { clampOpacity, hexToRgb, rgbToHex, withAlpha } from '@/lib/indicator-style';

export type ColorPickerSlots = { opacity?: boolean; lineWidth?: boolean; lineType?: boolean };
export type ColorPickerPatch = { color: string; opacity?: number; lineWidth?: number; lineType?: string };
export type ColorPickerValue = { color: string; opacity?: number; lineWidth?: number; lineType?: string };

// EyeDropper is a Chromium-only browser global; declare + narrow once at the edge.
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

const DEFAULT_FAVORITES = ['#2962ff', '#089981', '#f23645', '#e5a529', '#8b5cf6', '#d9a126', '#9970d9', '#ffffff'];

export function ColorPickerPopover({ value, slots = {}, lineTypeOptions = PICKER_LINE_TYPE_OPTIONS, onChange, onClose, anchorRef, favorites = DEFAULT_FAVORITES, onFavoritesChange }: {
  value: ColorPickerValue;
  slots?: ColorPickerSlots;
  lineTypeOptions?: readonly { value: string; label: string }[];
  onChange: (patch: ColorPickerPatch) => void;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  favorites?: string[];
  onFavoritesChange?: (favorites: string[]) => void;
}) {
  const hsv = useMemo(() => rgbToHsv(hexToRgb(value.color || FALLBACK) ?? { r: 34, g: 106, b: 158 }), [value.color]);
  const [hex, setHex] = useState(value.color || FALLBACK);
  const popoverRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ target: 'sv' | 'hue' | 'opacity' } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [favoritesList, setFavoritesList] = useState(favorites);
  const eyeDropper = !!eyeDropperInstance();
  const titleId = useId();

  useEffect(() => { setHex(value.color || FALLBACK); }, [value.color]);

  const emit = useCallback((hsvNext: Hsv, opacity = value.opacity, extra?: Partial<ColorPickerPatch>) => {
    const rgb = hsvToRgb(hsvNext);
    onChange({ color: rgbToHex(rgb), opacity: slots.opacity ? clampOpacity(opacity) : undefined, lineWidth: slots.lineWidth ? value.lineWidth ?? 1 : undefined, lineType: slots.lineType ? value.lineType ?? 'line' : undefined, ...extra });
  }, [onChange, slots.opacity, slots.lineWidth, slots.lineType, value.opacity, value.lineWidth, value.lineType]);

  // Close on outside mousedown (capture, matching the source implementation).
  useEffect(() => {
    const listener = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('mousedown', listener, true);
    return () => document.removeEventListener('mousedown', listener, true);
  }, [onClose, anchorRef]);

  // Window-level drag handlers while a slider is being dragged.
  useEffect(() => {
    if (!dragging) return;
    const move = (event: MouseEvent) => {
      const drag = dragRef.current;
      const host = drag?.target === 'hue' ? popoverRef.current?.querySelector<HTMLElement>('.color-picker-hue')
        : drag?.target === 'opacity' ? popoverRef.current?.querySelector<HTMLElement>('.color-picker-opacity')
        : popoverRef.current?.querySelector<HTMLElement>('.color-picker-sv');
      if (!drag || !host) return;
      const rect = host.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
      const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height)));
      if (drag.target === 'sv') emit({ ...hsv, s: x, v: 1 - y });
      else if (drag.target === 'hue') emit({ ...hsv, h: x * 360 });
      else emit(hsv, x);
    };
    const up = () => { dragRef.current = null; setDragging(false); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
  }, [dragging, hsv, emit]);

  const startDrag = (target: 'sv' | 'hue' | 'opacity') => (event: React.MouseEvent) => {
    event.preventDefault();
    dragRef.current = { target };
    setDragging(true);
  };

  const commitHex = (text: string) => {
    setHex(text);
    const rgb = hexToRgb(text);
    if (!rgb) return;
    emit(rgbToHsv(rgb));
  };

  const applyFavorite = (favorite: string) => {
    const rgb = hexToRgb(favorite);
    if (rgb) emit(rgbToHsv(rgb));
  };

  const saveFavorite = () => {
    const next = favoritesList.includes(value.color.toLowerCase()) ? favoritesList : [...favoritesList, value.color.toLowerCase()];
    setFavoritesList(next);
    onFavoritesChange?.(next);
  };

  const pickWithEyedropper = async () => {
    const dropper = eyeDropperInstance();
    if (!dropper) return;
    try {
      const result = await dropper.open();
      const hexPick = String(result.sRGBHex ?? '').slice(0, 7).toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(hexPick)) applyFavorite(hexPick);
    } catch { /* cancelled */ }
  };

  const hueColor = rgbToHex(hsvToRgb({ h: hsv.h, s: 1, v: 1 }));
  const opacity = clampOpacity(value.opacity) ?? 1;
  const isFavorite = favoritesList.includes(value.color.toLowerCase());

  return <div ref={popoverRef} className="color-picker" role="dialog" aria-labelledby={titleId} onMouseDown={event => event.stopPropagation()}>
    <div className="color-picker-sv" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hueColor})` }} onMouseDown={startDrag('sv')}>
      <span className="color-picker-sv-cursor" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
    </div>
    <div className="color-picker-hue-row">
      <div className="color-picker-hue" style={{ background: 'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)' }} onMouseDown={startDrag('hue')}>
        <span className="color-picker-hue-cursor" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
    </div>
    <div className="color-picker-preview"><span className="color-picker-preview-fill" style={{ background: withAlpha(value.color, opacity) }} /><span className="color-picker-rgb">{(() => { const rgb = hexToRgb(value.color); return rgb ? `${rgb.r}, ${rgb.g}, ${rgb.b}` : ''; })()}</span></div>
    <div className="color-picker-hex"><label htmlFor={titleId + '-hex'}>Hex</label><input id={titleId + '-hex'} type="text" maxLength={7} value={hex} onChange={event => commitHex(event.target.value)} /></div>
    <div className="color-picker-actions">
      {eyeDropper && <button type="button" className="color-picker-action" title="Pick color from screen" aria-label="Pick color from screen" onClick={pickWithEyedropper}><Pipette size={16} /></button>}
      <button type="button" className={'color-picker-action' + (isFavorite ? ' active' : '')} title={isFavorite ? 'Already saved as favorite' : 'Save current as favorite'} aria-label={isFavorite ? 'Already saved as favorite' : 'Save current as favorite'} onClick={saveFavorite}><Star size={16} /></button>
    </div>
    {(slots.opacity || slots.lineWidth || slots.lineType) && <div className="color-picker-slots">
      {slots.opacity && <div className="color-picker-row" data-row="opacity"><span className="color-picker-row-label">Opacity</span><div className="color-picker-opacity" style={{ background: `linear-gradient(to right, transparent, ${value.color})` }} onMouseDown={startDrag('opacity')}><span className="color-picker-opacity-cursor" style={{ left: `${opacity * 100}%` }} /></div></div>}
      {slots.lineWidth && <div className="color-picker-row" data-row="lineWidth"><span className="color-picker-row-label">Line width</span><input type="number" min={1} max={5} step={1} value={value.lineWidth ?? 1} onChange={event => { const n = Number(event.target.value); if (Number.isFinite(n) && n >= 1 && n <= 5) onChange({ color: value.color, opacity: slots.opacity ? opacity : undefined, lineWidth: Math.round(n), lineType: slots.lineType ? value.lineType ?? 'line' : undefined }); }} /></div>}
      {slots.lineType && <div className="color-picker-row" data-row="lineType"><span className="color-picker-row-label">Line style</span><select value={value.lineType ?? 'line'} onChange={event => onChange({ color: value.color, opacity: slots.opacity ? opacity : undefined, lineWidth: slots.lineWidth ? value.lineWidth ?? 1 : undefined, lineType: event.target.value })}>{lineTypeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>}
    </div>}
    {favoritesList.length > 0 && <div className="color-picker-favorites"><span className="color-picker-favorites-label">Favorites</span><div className="color-picker-fav-list">{favoritesList.map(favorite => <button key={favorite} type="button" className={'color-picker-fav-swatch' + (favorite === value.color.toLowerCase() ? ' active' : '')} data-hex={favorite} title={favorite} aria-label={'Use favorite ' + favorite} style={{ background: favorite }} onClick={() => applyFavorite(favorite)} />)}</div></div>}
  </div>;
}

// Swatch button + managed popover state. Renders the button; hosts decide
// where the popover mounts (portal-less: rendered inline after the button,
// position: fixed via CSS).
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
  const anchorRef = useRef<HTMLElement | null>(null);
  useEffect(() => { anchorRef.current = buttonRef.current; }, [open]);
  return <>
    <button ref={buttonRef} type="button" className="indicator-style-swatch" aria-label={ariaLabel} title="Pick color" disabled={disabled} style={{ ['--swatch-color' as string]: withAlpha(value.color, value.opacity) }} onClick={event => { event.preventDefault(); event.stopPropagation(); setOpen(previous => !previous); }} />
    {open && <ColorPickerPopover value={value} slots={slots} lineTypeOptions={lineTypeOptions} onChange={onChange} onClose={() => setOpen(false)} anchorRef={anchorRef} favorites={favorites} onFavoritesChange={onFavoritesChange} />}
  </>;
}
