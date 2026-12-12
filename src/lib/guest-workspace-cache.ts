import { DEFAULT_WORKSPACE } from './instruments';
import { parseWorkspace } from './validation';
import type { Workspace } from './types';

export const GUEST_WORKSPACE_CACHE_KEY = 'firstchartview-guest-chart-preferences-v1';
const fields = ['symbol', 'interval', 'chartType', 'indicators', 'indicatorSettings',
  'watchlist', 'watchlists', 'activeWatchlistId', 'showVolume', 'showGrid',
  'volumeOverlay', 'chartStyleSettings', 'timezone', 'referenceStyle'] as const;
type Preferences = Pick<Workspace, typeof fields[number]>;
type CacheStorage = Pick<Storage, 'getItem' | 'setItem'>;
function pick(input: object): Preferences {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(input, key) && (input as Workspace)[key] !== undefined)
    .map(key => [key, (input as Workspace)[key]])) as Preferences;
}
function validate(input: unknown): Preferences {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid guest preferences');
  return pick(parseWorkspace({ ...structuredClone(DEFAULT_WORKSPACE), ...pick(input), mode: 'live' }));
}
// Account data, notes, paper balances, credentials and CustomScript source are not
// copied into this guest preference record. Drawings/CustomScript retain their caches.
export function readGuestWorkspacePreferences(storage?: CacheStorage): Preferences | null {
  try {
    const raw = (storage ?? localStorage).getItem(GUEST_WORKSPACE_CACHE_KEY);
    if (!raw || raw.length > 200000) return null;
    const saved = JSON.parse(raw);
    return saved.version === 1 ? validate(saved.preferences) : null;
  } catch { return null; }
}
export function cacheGuestWorkspacePreferences(workspace: Workspace, storage?: CacheStorage): boolean {
  try {
    const preferences = validate(workspace);
    (storage ?? localStorage).setItem(GUEST_WORKSPACE_CACHE_KEY, JSON.stringify({ version: 1, preferences }));
    return true;
  } catch { return false; }
}
