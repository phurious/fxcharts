import type { CustomScriptInput, CustomScriptInputValue } from './types';
export const CUSTOM_SCRIPT_SOURCES = ['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'hlcc4'];
export function customScriptInputError(input: CustomScriptInput, value: CustomScriptInputValue): string | null {
  const invalid = 'Enter a valid value for ' + input.name + '.';
  if (['int', 'float', 'price', 'time'].includes(input.type)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || (['int', 'time'].includes(input.type) && !Number.isInteger(value)) || (input.minval !== undefined && value < input.minval) || (input.maxval !== undefined && value > input.maxval)) return invalid;
  } else if (input.type === 'bool') { if (typeof value !== 'boolean') return invalid; }
  else if (typeof value !== 'string' || value.length > 500) return invalid;
  if (input.options && !input.options.includes(value)) return invalid;
  if (input.type === 'source' && !CUSTOM_SCRIPT_SOURCES.includes(String(value))) return invalid;
  if (input.type === 'timeframe' && !/^(?:|[1-9][0-9]*|(?:[1-9][0-9]*)?[SDWM])$/.test(String(value))) return invalid;
  if (input.type === 'session' && !/^(?:24x7|(?:[0-2][0-9][0-5][0-9]-[0-2][0-9][0-5][0-9])(?:,[0-2][0-9][0-5][0-9]-[0-2][0-9][0-5][0-9])*(?::[1-7]+)?)$/.test(String(value))) return invalid;
  if (input.type === 'session' && value !== '24x7' && String(value).split(':')[0].match(/[0-9]{4}/g)?.some(time => Number(time.slice(0, 2)) > 23)) return invalid;
  if (input.type === 'color' && !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(String(value))) return invalid;
  return null;
}
// datetime-local edits use UTC explicitly so saved epoch milliseconds are
// independent of the browser's local timezone.
export function customScriptInputTime(value: CustomScriptInputValue) {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 8640000000000000 ? new Date(value).toISOString().slice(0, 19) : '';
}
