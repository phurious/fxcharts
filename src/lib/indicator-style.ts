// Per-instance indicator styling, ported from Charts.Web's inst.style model:
//   style[plotId] = { color?, opacity?, lineType?, lineWidth? }
// plus the synthetic "__chip" key holding the legend chip color, and the
// synthetic "v" key used for single-value (recorded) series. Overrides are
// merged onto the colors declared by the Pine script / built-in palette.
import type { CustomScriptInput, CustomScriptInputValue, IndicatorSettings, TechnicalIndicator } from './types';

export type PlotStyleOverride = { color?: string; opacity?: number; lineType?: 'line' | 'step' | 'histogram'; lineWidth?: number };
export type IndicatorStyleMap = Record<string, PlotStyleOverride> & { __chip?: PlotStyleOverride };

export const CHIP_KEY = '__chip';
export const VALUE_KEY = 'v';
export const DEFAULT_INDICATOR_COLOR = '#2d6a9e';

const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX8 = /^#[0-9a-f]{8}$/i;
const HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && (HEX6.test(value) || HEX8.test(value) || HEX3.test(value));
}

export function clampOpacity(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : undefined;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const h = String(hex ?? '').trim();
  const m3 = HEX3.exec(h);
  if (m3) return { r: parseInt(m3[1] + m3[1], 16), g: parseInt(m3[2] + m3[2], 16), b: parseInt(m3[3] + m3[3], 16) };
  return HEX6.test(h) ? { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) } : null;
}

// withAlpha() equivalent: hex (+ optional opacity) → css color. Returns the
// input untouched when it is not a plain 6/3-digit hex (8-digit or rgba
// values keep their own alpha).
export function withAlpha(color: string | undefined, opacity?: number): string {
  if (!color) return DEFAULT_INDICATOR_COLOR;
  if (!isHexColor(color) || color.length !== 7) return color;
  if (opacity == null || opacity >= 1) return color;
  const rgb = hexToRgb(color);
  if (!rgb) return color;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.max(0, Math.min(1, opacity))})`;
}

// "#rrggbbaa" / "rgba(r,g,b,a)" → { color: "#rrggbb", opacity } for Pine color inputs.
export function splitHexAlpha(value: unknown): { color: string; opacity: number } {
  const raw = String(value ?? '').trim();
  if (raw.length === 9 && HEX8.test(raw)) {
    const alpha = parseInt(raw.slice(7), 16);
    return { color: raw.slice(0, 7), opacity: Math.round((alpha / 255) * 100) / 100 };
  }
  const rgba = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(raw);
  if (rgba) {
    const color = rgbToHex({ r: Number(rgba[1]), g: Number(rgba[2]), b: Number(rgba[3]) });
    const opacity = rgba[4] !== undefined ? (clampOpacity(Number(rgba[4])) ?? 1) : 1;
    return { color, opacity: Math.round(opacity * 100) / 100 };
  }
  const rgb = hexToRgb(raw);
  if (!rgb) return { color: DEFAULT_INDICATOR_COLOR, opacity: 1 };
  return { color: rgbToHex(rgb), opacity: 1 };
}

export function joinHexAlpha(color: string, opacity: unknown): string {
  const rgb = hexToRgb(color);
  if (!rgb) return '';
  const op = clampOpacity(opacity) ?? 1;
  if (op >= 1) return rgbToHex(rgb);
  const f = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${f(rgb.r)}${f(rgb.g)}${f(rgb.b)}${f(op * 255)}`;
}

export function rgbToHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const f = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}

export function parseIndicatorStyle(value: unknown): IndicatorStyleMap | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out: IndicatorStyleMap = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const style: PlotStyleOverride = {};
    if (isHexColor(raw.color)) style.color = raw.color.slice(0, 7);
    const opacity = clampOpacity(raw.opacity);
    if (opacity != null) style.opacity = opacity;
    if (raw.lineType === 'line' || raw.lineType === 'step' || raw.lineType === 'histogram') style.lineType = raw.lineType;
    if (typeof raw.lineWidth === 'number' && Number.isFinite(raw.lineWidth) && raw.lineWidth >= 1 && raw.lineWidth <= 5) style.lineWidth = Math.round(raw.lineWidth);
    if (Object.keys(style).length) out[key] = style;
  }
  return Object.keys(out).length ? out : undefined;
}

// Chip color resolution mirrors Charts.Web: style.__chip.color ?? instance color ?? null.
export function chipColor(instance: { style?: IndicatorStyleMap; color?: string }): string | undefined {
  return instance.style?.[CHIP_KEY]?.color ?? (isHexColor(instance.color) ? instance.color.slice(0, 7) : undefined);
}

export function plotOverride(style: IndicatorStyleMap | undefined, plotId: string): PlotStyleOverride | undefined {
  return style?.[plotId];
}

export function styleForPlot(style: IndicatorStyleMap | undefined, plotId: string): PlotStyleOverride | undefined {
  return style?.[plotId] ?? style?.[VALUE_KEY];
}

export type FormattedIndicatorTitle = { name: string; lengths: string; full: string };

// Ported from Charts.Web app.js#formatIndicatorTitle: appends visible numeric
// Pine inputs (length, fast, slow, signal, multiplier, etc.) in declaration
// order after the indicator's base name while skipping display="none" and
// non-numeric inputs (source, bool, string, timeframe, color).
export function formatCustomIndicatorTitle(
  instance: { name: string; inputs?: Record<string, CustomScriptInputValue> },
  result?: { title?: string; inputs?: CustomScriptInput[] } | null,
): FormattedIndicatorTitle {
  const name = String(result?.title || instance.name || '').trim();
  const schema = result?.inputs;
  if (!schema?.length) return { name, lengths: '', full: name };
  const nums: string[] = [];
  for (const entry of schema) {
    if (!entry || entry.display === 'none' || entry.active === false) continue;
    if (entry.type !== 'int' && entry.type !== 'float' && entry.type !== 'number' && entry.type !== 'price') continue;
    const raw = instance.inputs?.[entry.id] ?? entry.defval;
    if (raw == null || raw === '') continue;
    const num = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(num)) continue;
    nums.push(String(num));
    if (nums.length >= 8) break;
  }
  const lengths = nums.join(', ');
  return { name, lengths, full: lengths ? `${name} ${lengths}` : name };
}

export function formatTechnicalIndicatorTitle(
  indicator: TechnicalIndicator,
  settings: IndicatorSettings,
): FormattedIndicatorTitle {
  const values = Object.values(settings[indicator]).map(v => String(v));
  const lengths = values.join(', ');
  return { name: indicator, lengths, full: lengths ? `${indicator} ${lengths}` : indicator };
}
