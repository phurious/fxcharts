import type { Candle, CustomScriptDocument, CustomScriptInputValue, CustomScriptInstance, CustomScriptResult } from './types';
import { isHexColor, parseIndicatorStyle } from './indicator-style';
import { publicationId, type PublishedReference } from './publications';

// Custom strategy execution is intentionally limited to the built-in manifests
// below. Arbitrary source text is never evaluated in Community edition.
export const MAX_CUSTOM_SCRIPT_SOURCE = 2_000_000;
export const MAX_CUSTOM_SCRIPT_BARS = Number.POSITIVE_INFINITY;
export const MAX_CUSTOM_SCRIPT_DOCUMENTS = 5_000;
export const MAX_CUSTOM_SCRIPT_INSTANCES = 1_000;

export function validateCustomScriptSource(source: string) {
  if (typeof source !== 'string' || !source.trim() || source.length > MAX_CUSTOM_SCRIPT_SOURCE) throw new Error('Script source cannot be empty.');
}
export function customScriptScriptKind(source: string): 'strategy' | 'indicator' | null {
  if (/kind\s*:\s*["']firstchartview\.builtin-strategy["']/.test(source)) return 'strategy';
  return null;
}
export function assertSupportedCustomScript(source: string) {
  validateCustomScriptSource(source);
  throw new Error('Custom source execution is not included in FirstChartView Community.');
}
export function assertSupportedStrategy(source: string) {
  validateCustomScriptSource(source);
  if (!/kind\s*:\s*["']firstchartview\.builtin-strategy["']/.test(source)) throw new Error('Use a FirstChartView built-in strategy document. The independent JavaScript strategy API is still in preparation.');
}
function validId(id: unknown) { return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id); }
function validName(name: unknown) { return typeof name === 'string' && !!name.trim() && name.length <= 80 && !/\p{Cc}/u.test(name); }
export function parseCustomScriptInputs(input: unknown): Record<string, CustomScriptInputValue> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 500) throw new Error('Invalid script inputs');
  const result: Record<string, CustomScriptInputValue> = {};
  for (const [key, value] of Object.entries(input)) {
    if (key.length > 100 || ['__proto__', 'constructor', 'prototype'].includes(key) || !['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value)) || (typeof value === 'string' && value.length > 500)) throw new Error('Invalid script input');
    result[key] = value as CustomScriptInputValue;
  }
  return result;
}
export function parseCustomScriptDocuments(input: unknown): CustomScriptDocument[] {
  if (!Array.isArray(input) || input.length > MAX_CUSTOM_SCRIPT_DOCUMENTS) throw new Error(`Save up to ${MAX_CUSTOM_SCRIPT_DOCUMENTS} scripts.`);
  const ids = new Set<string>();
  return input.map(value => {
    if (!value || !validId(value.id) || ids.has(value.id) || !validName(value.name) || !Number.isFinite(value.updatedAt) || value.updatedAt < 0) throw new Error('Invalid saved script');
    validateCustomScriptSource(value.source); ids.add(value.id);
    return { id: value.id, name: value.name.trim(), source: value.source, updatedAt: value.updatedAt };
  });
}
export function parseCustomScriptInstances(input: unknown): CustomScriptInstance[] {
  if (!Array.isArray(input) || input.length > MAX_CUSTOM_SCRIPT_INSTANCES) throw new Error(`Add up to ${MAX_CUSTOM_SCRIPT_INSTANCES} scripts per chart.`);
  const ids = new Set<string>();
  return input.map(value => {
    if (!value || !validId(value.id) || ids.has(value.id) || !validId(value.scriptId) || !validName(value.name) || (value.hidden !== undefined && typeof value.hidden !== 'boolean')) throw new Error('Invalid chart script');
    validateCustomScriptSource(value.source); ids.add(value.id);
    if (value.publication !== undefined && (!publicationId(value.publication?.id) || !Number.isSafeInteger(value.publication?.version) || value.publication.version < 1 || value.publication.version > 200)) throw new Error('Invalid publication reference');
    const style = value.style !== undefined ? parseIndicatorStyle(value.style) : undefined;
    const color = isHexColor(value.color) ? value.color.slice(0, 7) : undefined;
    return { id: value.id, scriptId: value.scriptId, name: value.name.trim(), source: value.source, inputs: parseCustomScriptInputs(value.inputs ?? {}), ...(value.hidden !== undefined ? { hidden: value.hidden } : {}), ...(style ? { style } : {}), ...(color ? { color } : {}), ...(value.publication ? { publication: { id: value.publication.id, version: value.publication.version } } : {}) };
  });
}
export function parseCustomStrategies(input: unknown): CustomScriptInstance[] {
  const scripts = parseCustomScriptInstances(input);
  if (scripts.some(script => customScriptScriptKind(script.source) !== 'strategy' || script.publication)) throw new Error('Chart strategies must be private strategy documents.');
  return scripts;
}
// Runs Pine through the Python engine via /api/pine/run. `source` may be a
// built-in script id (from pine/builtins/*.pine) or raw Pine text; the route
// decides which based on whether a compiled builtin matches.
export async function runCustomScript(source: string, candles: Candle[], symbol: string, interval: string, inputs: Record<string, CustomScriptInputValue> = {}, signal?: AbortSignal, _publication?: PublishedReference): Promise<CustomScriptResult> {
  const isBuiltin = !/\n/.test(source) && /^[a-z0-9_-]+$/.test(source);
  const response = await fetch('/api/pine/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(isBuiltin ? { scriptId: source, bars: candles, symbol, timeframe: interval, inputs } : { source, bars: candles, symbol, timeframe: interval, inputs }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    const message = await response.json().then((body: { error?: string }) => body.error ?? `Pine run failed (${response.status})`).catch(() => `Pine run failed (${response.status})`);
    throw new Error(message);
  }
  return await response.json() as CustomScriptResult;
}
