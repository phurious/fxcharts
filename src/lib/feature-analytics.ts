import { googleAnalyticsMeasurementId } from './google-analytics';

const parameterRules = {
  open_chart: ['entry_page'], chart_view: [], try_strategy: [], start_paper_trading: [],
  chart_ready: [], strategy_added: [], indicator_added: ['indicator_type'],
  replay_started: [], replay_used: [],
  backtest_completed: ['trigger'], paper_order_filled: ['context'],
  workspace_restored: ['restore_source'], workspace_restore_failed: ['reason', 'cache_state'],
  workspace_save_succeeded: [], workspace_save_failed: [],
  strategy_example_viewed: ['strategy_example'],
  strategy_example_action: ['strategy_example', 'action', 'entry_page'],
  chart_load_started: [], chart_load_completed: ['load_bucket'],
  chart_load_failed: [], customScript_compile_failed: [], backtest_failed: [],
} as const;
export type FeatureEvent = keyof typeof parameterRules;
export type FeatureParameters = {
  context?: 'live' | 'demo' | 'replay';
  indicator_type?: 'built_in' | 'customScript' | 'published';
  trigger?: 'chart' | 'manual';
  restore_source?: 'browser' | 'cloud' | 'default';
  reason?: 'timeout' | 'request';
  cache_state?: 'available' | 'empty';
  entry_page?: 'comparison' | 'crypto' | 'strategy' | 'community' | 'feature' | 'guide' | 'chart' | 'other';
  strategy_example?: 'ema-crossover' | 'rsi-mean-reversion' | 'bollinger-re-entry' | 'donchian-breakout' | 'ema-atr-exits';
  action?: 'add' | 'view_source' | 'download';
  load_bucket?: 'under_1s' | '1_to_3s' | '3_to_8s' | 'over_8s';
};
const values = {
  context: ['live', 'demo', 'replay'],
  indicator_type: ['built_in', 'customScript', 'published'],
  trigger: ['chart', 'manual'],
  restore_source: ['browser', 'cloud', 'default'],
  reason: ['timeout', 'request'],
  cache_state: ['available', 'empty'],
  entry_page: ['comparison', 'crypto', 'strategy', 'community', 'feature', 'guide', 'chart', 'other'],
  strategy_example: ['ema-crossover', 'rsi-mean-reversion', 'bollinger-re-entry', 'donchian-breakout', 'ema-atr-exits'],
  action: ['add', 'view_source', 'download'],
  load_bucket: ['under_1s', '1_to_3s', '3_to_8s', 'over_8s'],
};
let measurementId: string | null = null;
const pending: { event: FeatureEvent; parameters: Record<string, string> }[] = [];

function send(event: FeatureEvent, parameters: Record<string, string>) {
  try {
    if (!measurementId || !window.gtag) return false;
    window.gtag('event', event, { ...parameters, send_to: measurementId });
    return true;
  } catch { return false; } // Analytics must never interrupt a chart or order.
}

// Called after Google's config and sanitized page context are queued. Early
// chart/cache callbacks cannot otherwise assume the parent effect has run.
export function configureFeatureAnalytics(id: string) {
  measurementId = googleAnalyticsMeasurementId(id);
  if (typeof window === 'undefined' || !measurementId) return;
  for (const item of pending.splice(0)) send(item.event, item.parameters);
}

export function recordFeatureEvent(event: FeatureEvent, input: FeatureParameters = {}): boolean {
  if (typeof window === 'undefined' || !Object.hasOwn(parameterRules, event)) return false;
  const parameters: Record<string, string> = { feature: event };
  // Select a small event-specific enum. Never forward caller objects, account
  // IDs, symbol/script names, source, orders, prices, results or private URLs.
  for (const key of parameterRules[event]) {
    const value = input[key];
    if (typeof value === 'string' && (values[key] as readonly string[]).includes(value)) parameters[key] = value;
  }
  if (measurementId && window.gtag) return send(event, parameters);
  if (pending.length >= 100) return false;
  pending.push({ event, parameters });
  return true;
}

export function createFeatureEventTracker() {
  const recorded = new Set<string>();
  return {
    recordOnce(event: FeatureEvent, localKey: string, parameters: FeatureParameters = {}) {
      const key = event + ':' + localKey;
      if (recorded.has(key) || !recordFeatureEvent(event, parameters)) return;
      recorded.add(key);
      if (recorded.size > 256) recorded.delete(recorded.values().next().value!);
    },
  };
}
const pageTracker = createFeatureEventTracker();
export function featureEntryPage(path: string): NonNullable<FeatureParameters['entry_page']> {
  if (path === '/crypto-charting-software') return 'crypto';
  if (path.startsWith('/scripts/strategies')) return 'strategy';
  if (path === '/scripts') return 'community';
  if (path.startsWith('/features')) return 'feature';
  if (path.startsWith('/guides')) return 'guide';
  return path === '/' || path === '/chart' ? 'chart' : 'other';
}
export function recordFeatureEventOnce(event: FeatureEvent, localKey: string, parameters: FeatureParameters = {}) {
  pageTracker.recordOnce(event, localKey, parameters);
}
