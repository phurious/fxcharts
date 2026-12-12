import type { CustomScriptDocument } from './types';
import type { StrategyExampleSlug } from './strategy-example-ids';
export type { StrategyExampleSlug } from './strategy-example-ids';

export type StrategyExample = { slug: StrategyExampleSlug; id: string; name: string; description: string; approach: string; source: string };
const builtin = (id: string, parameters: Record<string, number>) => [
  'export default {',
  '  kind: "firstchartview.builtin-strategy",',
  '  id: "'+id+'",',
  '  parameters: '+JSON.stringify(parameters)+',',
  '};',
].join('\n');

export const STRATEGY_EXAMPLE_LICENSE = ['MIT License', '', 'Copyright (c) 2026 FirstChartView Community', ''].join('\n');
export const STRATEGY_EXAMPLES: StrategyExample[] = [
  { slug: 'ema-crossover', id: 'builtin-strategy-ema', name: 'EMA crossover', approach: 'Trend following', description: 'Buy when a fast EMA crosses above a slow EMA; close when it crosses below.', source: builtin('ema-crossover', { fastLength: 9, slowLength: 21 }) },
];
export const strategyExample = (slug: string) => STRATEGY_EXAMPLES.find(example => example.slug === slug);
export const strategyExampleDocument = (example: StrategyExample): CustomScriptDocument => ({ id: example.id, name: example.name, source: example.source, updatedAt: 0 });
export const searchStrategyExamples = (query: string) => STRATEGY_EXAMPLES.filter(example => (example.name + ' '+example.description + ' '+example.approach).toLowerCase().includes(query.trim().toLowerCase()));
