'use client';
import { useEffect, useState } from 'react';
import type { PublicTrade } from './types';
import { requestJson } from './hooks';
import { isSupportedSymbol } from './instruments';
import { parseMarketKey } from './markets';
import { liveStreamClient } from './live-stream-client';

type TradeWindow = {
  trades: PublicTrade[];
  recordedFrom: number | null;
  recordedTo: number | null;
  limited: boolean;
  partial: boolean;
  refreshError?: string;
};

const EMPTY: PublicTrade[] = [];
const MAX_CLIENT_TICKS = 25_000;

export function useChartTrades(symbol: string, from: number, before: number, enabled: boolean, replay: boolean) {
  const key = `${symbol}:${from}:${before}`;
  const [value, setValue] = useState<{ key: string; data: TradeWindow } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !Number.isFinite(from) || !Number.isFinite(before) || before <= from) return;
    const controller = new AbortController();
    let busy = false;
    let liveTicksActive = false;
    setError(null);

    const load = async () => {
      if (busy || liveTicksActive) return;
      busy = true;
      try {
        const data = await requestJson<TradeWindow>(
          '/api/chart-trades?' + new URLSearchParams({ symbol, from: String(from), before: String(before) }),
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setValue(prev => {
            if (!prev || prev.key !== key || !prev.data.trades.length) return { key, data };
            const lastLoaded = data.trades.at(-1)?.time ?? 0;
            const newerLive = prev.data.trades.filter(trade => trade.time > lastLoaded);
            const merged = newerLive.length ? [...data.trades, ...newerLive] : data.trades;
            return { key, data: { ...data, trades: merged, recordedTo: merged.at(-1)?.time ?? data.recordedTo } };
          });
          setError(data.refreshError ?? null);
        }
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Trade history unavailable');
      } finally {
        busy = false;
      }
    };

    void load();
    let seq = 0;
    const isOanda = parseMarketKey(symbol)?.provider === 'oanda';
    const unsubscribe = !replay && isOanda && isSupportedSymbol(symbol)
      ? liveStreamClient().subscribe(symbol, null, event => {
          if (controller.signal.aborted || event.type !== 'update' || event.update.kind !== 'quote') return;
          const price = event.update.quote.price;
          if (!Number.isFinite(price) || price <= 0) return;
          liveTicksActive = true;
          const rawTime = event.update.eventTime || event.update.receivedAt || Date.now();
          setValue(prev => {
            const base = prev && prev.key === key
              ? prev.data
              : { trades: [], recordedFrom: rawTime, recordedTo: rawTime, limited: false, partial: false };
            const last = base.trades.at(-1);
            const safeTime = last && rawTime <= last.time ? last.time + 1 : rawTime;
            const nextTrades = [...base.trades, { id: `live-${safeTime}-${++seq}`, time: safeTime, price, amount: 1 }];
            if (nextTrades.length > MAX_CLIENT_TICKS) nextTrades.splice(0, nextTrades.length - 20_000);
            return {
              key,
              data: {
                ...base,
                trades: nextTrades,
                recordedFrom: base.recordedFrom ?? safeTime,
                recordedTo: safeTime,
              },
            };
          });
        })
      : null;

    const timer = replay ? null : setInterval(load, 10_000);
    return () => {
      controller.abort();
      unsubscribe?.();
      if (timer) clearInterval(timer);
    };
  }, [key, enabled, replay, symbol, from, before]);

  // During replay the window advances every step; show the previous window's
  // ticks instead of flickering to loading while the next fetch is in flight.
  const data = enabled && value ? value.data : null;
  return { trades: data?.trades ?? EMPTY, data, error: enabled ? error : null, loading: enabled && !value && !error };
}
