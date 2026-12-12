import type { SeriesMarker, UTCTimestamp } from 'lightweight-charts';
import type { BacktestResult } from './backtest';
import type { Candle } from './types';

export type StrategyChartResult = { id: string; name: string; result: BacktestResult };
export type StrategyMarker = SeriesMarker<UTCTimestamp> & { fillTime: number; kind: 'long' | 'short' | 'exit-long' | 'exit-short'; strategyId: string };
export function strategyMarkers(strategies: StrategyChartResult[], candles: Candle[]): StrategyMarker[] {
  const markers: StrategyMarker[] = [];
  const multiple = strategies.length > 1;
  const exactTimes = new Map(candles.map(c => [c.time, c.time]));
  const derived = candles.filter(c => c.sourceTime !== undefined);
  const displayedTime = (time: number) => {
    if (!derived.length) return exactTimes.get(time);
    // Source intervals are ordered, including repeated Renko/range source bars.
    // Pick the first matching displayed bar without scanning the whole chart.
    let low = 0, high = derived.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((derived[mid].sourceEndTime ?? derived[mid].sourceTime!) < time) low = mid + 1;
      else high = mid;
    }
    const candle = derived[low];
    return candle && time >= candle.sourceTime! && time <= (candle.sourceEndTime ?? candle.sourceTime!) ? candle.time : undefined;
  };
  for (const strategy of strategies) for (const trade of strategy.result.trades) {
    const add = (fillTime: number, exit: boolean) => {
      const time = displayedTime(fillTime);
      if (time === undefined) return;
      const long = trade.side === 'long', buy = exit ? !long : long;
      const label = (exit ? 'Exit ' : '') + (long ? 'Long' : 'Short');
      markers.push({ time: time as UTCTimestamp, fillTime, id: strategy.id + ':' + trade.id + (exit ? ':exit' : ':entry'), strategyId: strategy.id,
        kind: exit ? long ? 'exit-long' : 'exit-short' : long ? 'long' : 'short',
        position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown',
        color: exit ? '#787b86' : long ? '#089981' : '#f23645', size: 1, text: multiple ? strategy.name + ' · ' + label : label });
    };
    add(trade.entryTime, false);
    if (trade.status === 'closed' && trade.exitTime !== null) add(trade.exitTime, true);
  }
  return markers.sort((a, b) => Number(a.time) - Number(b.time) || a.fillTime - b.fillTime || Number(b.kind.startsWith('exit')) - Number(a.kind.startsWith('exit')));
}
