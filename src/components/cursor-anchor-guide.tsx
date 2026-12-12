'use client';
import type { Pixel } from '@/lib/drawing-math';

export function CursorAnchorGuide({ points, color }: { points: Pixel[]; color: string }) {
  if (!points.length) return null;
  return <g data-cursor-anchors stroke={color} fill="none" strokeWidth={1} opacity={.45}>
    <title>Cursor input anchors. Dashed guides are not calculated market prices.</title>
    <path data-anchor-guide d={`M${points.map(p => `${p.x},${p.y}`).join('L')}`} strokeDasharray="3 4" />
    <path data-anchor-markers d={points.map(p => `M${p.x - 2},${p.y}a2,2 0 1,0 4,0a2,2 0 1,0 -4,0`).join(' ')} fill={color} stroke="none" />
  </g>;
}
