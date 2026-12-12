'use client';
// This source code is subject to MPL 2.0, https://mozilla.org/MPL/2.0/
// © Vhatkar — native rendering of the volume-strength S/R overlay.
import { memo, useMemo } from 'react';
import type { VhatkarResult } from '@/lib/vhatkar';
import { vhatkarTradeSections } from '@/lib/vhatkar';
import { formatInstrumentPrice } from '@/lib/instruments';

export type VhatkarProjection = { xs: (number | null)[]; labelXs: Map<number, number | null>; ys: Map<number, number | null>; width: number; height: number; from: number; to: number };
export const VhatkarOverlay = memo(function VhatkarOverlay({ result, projection: p, sideways, tradeZones = false, symbol, dark = false }: { result: VhatkarResult; projection: VhatkarProjection; sideways: boolean; tradeZones?: boolean; symbol: string; dark?: boolean }) {
  const y = (price: number | null) => price === null ? null : p.ys.get(price) ?? null;
  const recent = result.bars.slice(-3);
  const sections = useMemo(() => vhatkarTradeSections(result.bars), [result.bars]);
  const circles = (index: number, values: (number | null)[], kind: string) => {
    const x = p.xs[index]; if (x == null) return null;
    return values.map((value, i) => { const cy = y(value); return cy === null ? null : <circle key={`${kind}-${index}-${i}`} data-vhatkar-plot={kind} data-index={index} data-price={value} cx={x} cy={cy} r={1} fill="#000000e6" />; });
  };
  function fills(kind: 'long' | 'short' | 'sideways') {
    return recent.slice(1).map((bar, i) => {
      const before = recent[i], x1 = p.xs[before.index], x2 = p.xs[bar.index];
      if (x1 == null || x2 == null || kind !== 'sideways' && (before.direction !== kind || bar.direction !== kind)) return null;
      const pairs = kind === 'sideways' ? [[before.pivotHigh, before.pivotLow, bar.pivotHigh, bar.pivotLow]] : [
        [before.pivot, before.targets[0], bar.pivot, bar.targets[0]], [before.targets[0], before.targets[1], bar.targets[0], bar.targets[1]],
        [before.targets[1], before.targets[2], bar.targets[1], bar.targets[2]], [before.pivot, before.stop, bar.pivot, bar.stop],
      ];
      return pairs.map((prices, j) => {
        const ys = prices.map(y); if (ys.some(v => v === null)) return null;
        const color = kind === 'sideways' ? bar.pivotHigh !== null && bar.pivotLow !== null && bar.pivot !== null && Math.abs(bar.pivotHigh - bar.pivot) > Math.abs(bar.pivotLow - bar.pivot) ? '#0000ff' : '#ff0000' : j === 3 ? '#ff000099' : (dark ? ['#ffffff26', '#ffffff1a', '#ffffff0d'] : ['#00ffff40', '#80808026', '#c0c0c01a'])[j];
        return <path key={`${kind}-${bar.index}-${j}`} data-vhatkar-fill={kind === 'sideways' ? kind : j === 3 ? 'stop' : `tp${j + 1}`} d={`M${x1},${ys[0]}L${x1},${ys[1]}L${x2},${ys[3]}L${x2},${ys[2]}Z`} fill={color} />;
      });
    });
  }
  function zones(labelsOnly = false) {
    return sections.filter(s => s.endIndex + 1 >= p.from && s.startIndex <= p.to).map(section => {
      const left = p.xs[section.startIndex], right = p.xs[section.endIndex + 1];
      if (left == null || right == null) return null;
      const x1 = Math.max(0, left), x2 = Math.min(p.width, right);
      const prices = [section.entry, ...section.targets, section.stop];
      const names = ['Entry', 'T1', 'T2', 'T3', 'SL'];
      const colors = dark ? ['#ffffff26', '#ffffff1a', '#ffffff0d', '#ff000099'] : ['#00ffff40', '#80808026', '#c0c0c01a', '#ff000099'];
      const pairs = [[0, 1], [1, 2], [2, 3], [0, 4]];
      const current = section.endIndex === result.bars.length - 1;
      const badges = prices.flatMap((price, i) => {
        const cy = y(price);
        return price === null || cy === null || cy < 0 || cy > p.height ? [] : [{ name: names[i], price, cy, labelY: cy, text: `${names[i]} ${formatInstrumentPrice(symbol, price)}`, color: i === 4 ? '#c62828' : i === 0 ? '#131722' : i === 1 ? '#087f8c' : '#596577' }];
      }).sort((a, b) => a.cy - b.cy);
      let previous = -20;
      for (const badge of badges) { badge.labelY = Math.max(12, badge.cy, previous + 20); previous = badge.labelY; }
      // Keep bottom badges clear of the chart attribution/wordmark. Clamp
      // backward so a low T3 does not unnecessarily move every other label.
      let bottomLimit = p.height - 40;
      for (let i = badges.length - 1; i >= 0; i--) { badges[i].labelY = Math.min(badges[i].labelY, bottomLimit); bottomLimit = badges[i].labelY - 20; }
      const labelWidth = Math.max(74, ...badges.map(b => b.text.length * 6.5 + 14));
      const labelX = right + labelWidth + 12 < p.width ? right + 8 : Math.max(4, Math.min(p.width - labelWidth - 4, right - labelWidth - 6));
      if (labelsOnly) return current ? <g key={section.startIndex} data-testid="vhatkar-target-labels">{badges.map(badge => <g key={badge.name} data-vhatkar-target-label={badge.name} data-price={badge.price}>
        <path d={`M${Math.min(p.width, right)},${badge.cy}H${labelX + labelWidth / 2}V${badge.labelY}`} fill="none" stroke={badge.color} strokeWidth={1} strokeDasharray="2 2" />
        <rect x={labelX} y={badge.labelY - 9} width={labelWidth} height={18} rx={3} fill="white" stroke={badge.color} strokeWidth={1} />
        <text x={labelX + 6} y={badge.labelY + 4} fill={badge.color} fontSize={11} fontFamily="-apple-system,system-ui,sans-serif">{badge.text}</text>
      </g>)}</g> : null;
      return <g key={section.startIndex} data-vhatkar-section={section.direction} data-section-start={section.startIndex} data-section-end={section.endIndex} data-entry={section.entry}>
        <title>{section.direction === 'long' ? 'Long' : 'Short'} calculated trade section — not an executed order</title>
        {pairs.map(([a, b], i) => {
          const top = y(prices[a]), bottom = y(prices[b]); if (top === null || bottom === null) return null;
          const kind = i === 3 ? 'stop' : `tp${i + 1}`;
          return <g key={kind} data-vhatkar-zone={kind} data-zone-from={prices[a]} data-zone-to={prices[b]}>
            <path d={`M${x1},${top}H${x2}V${bottom}H${x1}Z`} fill={colors[i]} />
            <line x1={x1} x2={x2} y1={bottom} y2={bottom} stroke={i === 3 ? '#c6282866' : '#59657755'} strokeWidth={1} strokeDasharray="2 3" />
            {x2 - x1 > 55 && Math.abs(top - bottom) > 19 && <text x={x1 + 7} y={(top + bottom) / 2 + 4} fill={i === 3 ? '#9f1239' : i === 0 ? '#087f8c' : '#596577'} fontSize={11} fontFamily="-apple-system,system-ui,sans-serif">{i === 3 ? 'SL' : `T${i + 1}`}</text>}
          </g>;
        })}
      </g>;
    });
  }
  return <g data-testid="vhatkar-overlay" style={{ pointerEvents: 'none' }}>
    <title>S/R Vhatkar 4.0 — calculated volume-strength support/resistance</title>
    {tradeZones ? zones() : <>{fills('long')}{fills('short')}</>}{sideways && fills('sideways')}
    {result.bars.slice(Math.max(0, Math.floor(p.from) - 1), Math.ceil(p.to) + 1).map(bar => {
      const cy = y(bar.pivot), x = p.xs[bar.index];
      return cy === null || x == null ? null : <circle key={bar.index} data-vhatkar-plot="support" data-price={bar.pivot} data-index={bar.index} cx={x} cy={cy} r={2} fill={dark ? '#ffff00' : '#000000'} />;
    })}
    {recent.map(bar => <g key={bar.index}>{bar.direction && circles(bar.index, [bar.pivot, ...bar.targets, bar.stop], bar.direction)}{sideways && circles(bar.index, [bar.pivotHigh, bar.pivotLow], 'sideways')}</g>)}
    {result.levels.map(level => {
      const cy = y(level.price), x = p.xs[level.startIndex]; if (cy === null || x == null || x > p.width) return null;
      const color = level.state === 'fast' ? '#ff0000cc' : level.state === 'slow' ? '#0000ffcc' : dark ? '#ffffff1a' : '#000000';
      const text = level.ratio === null ? '' : `${level.state === 'fast' ? 'Fast' : 'Slow'} ${Math.round(level.ratio * 100) / 100}x`;
      const labelX = level.labelIndex === null ? null : p.labelXs.get(level.labelIndex);
      return <g key={level.id} data-vhatkar-level={level.id} data-price={level.price} data-volume={level.creationVolume} data-state={level.state}>
        <line x1={Math.max(0, x)} x2={p.width} y1={cy} y2={cy} stroke={color} strokeWidth={level.state === 'default' ? 2 : 3} strokeDasharray="1 4" />
        {text && labelX != null && <g data-vhatkar-label={level.state} transform={`translate(${labelX},${cy})`}><path d={`M0,0L6,-12H${text.length * 7.2 + 14}V12H6Z`} fill={color} /><text x={10} y={4} fill="white" fontFamily="-apple-system,system-ui,sans-serif" fontSize={12}>{text}</text></g>}
      </g>;
    })}
    {tradeZones && zones(true)}
  </g>;
});
