import type { IndicatorInputs, IndicatorSettings, TechnicalIndicator } from './types';

export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettings = {
  SMA: { period: 20 },
  EMA: { period: 50 },
  BB: { period: 20, multiplier: 2 },
  RSI: { period: 14 },
  MACD: { fast: 12, slow: 26, signal: 9 },
};

export function resolveIndicatorSettings(inputs?: IndicatorInputs): IndicatorSettings {
  return {
    SMA: { ...DEFAULT_INDICATOR_SETTINGS.SMA, ...inputs?.SMA },
    EMA: { ...DEFAULT_INDICATOR_SETTINGS.EMA, ...inputs?.EMA },
    BB: { ...DEFAULT_INDICATOR_SETTINGS.BB, ...inputs?.BB },
    RSI: { ...DEFAULT_INDICATOR_SETTINGS.RSI, ...inputs?.RSI },
    MACD: { ...DEFAULT_INDICATOR_SETTINGS.MACD, ...inputs?.MACD },
  };
}

export function parseIndicatorSettings(input: unknown): IndicatorInputs {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid indicator inputs');
  const settings: IndicatorInputs = {};
  for (const [indicator, fields] of Object.entries(input)) {
    if (!Object.hasOwn(DEFAULT_INDICATOR_SETTINGS, indicator) || !fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('Invalid indicator inputs');
    const id = indicator as TechnicalIndicator;
    const defaults = DEFAULT_INDICATOR_SETTINGS[id];
    const values = { ...defaults, ...fields } as Record<string, unknown>;
    for (const [key, value] of Object.entries(values)) {
      if (!Object.hasOwn(defaults, key) || typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Invalid ${indicator} inputs`);
      if (key === 'multiplier') {
        if (value <= 0 || value > 10) throw new Error('Deviation multiplier must be greater than 0 and at most 10');
      } else if (!Number.isInteger(value) || value < 1 || value > 500) throw new Error(`${indicator} periods must be integers from 1 to 500`);
    }
    if (id === 'MACD' && Number(values.fast) >= Number(values.slow)) throw new Error('MACD fast period must be smaller than slow period');
    Object.assign(settings, { [id]: values });
  }
  return settings;
}
