'use client';
import { useCallback, useEffect, useState } from 'react';
import type { AlertEvent, AlertRule } from './types';
import { requestJson } from './client-request';
export { requestJson, RequestError, setClientAuth } from './client-request';
export { useMarket, useWatchlistQuotes, usePrefetchMarketHistory } from './market-hooks';

export type AlertsData = { alerts: AlertRule[]; events: AlertEvent[]; worker: { heartbeat: number | null; error: string | null } };
export function useAlerts(enabled = true) {
  const [data, setData] = useState<AlertsData>({ alerts: [], events: [], worker: { heartbeat: null, error: null } });
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try { const result = await requestJson<AlertsData>('/api/alerts'); setData({ ...result, alerts: result.alerts.filter(alert => alert.mode === 'live'), events: result.events.filter(event => event.mode === 'live') }); setError(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Cannot load alerts'); }
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = window.setInterval(refresh, 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  return { ...data, error, refresh };
}
