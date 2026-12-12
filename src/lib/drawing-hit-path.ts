import type { DrawingPrimitive } from './drawing-geometry';

export function primitiveHitPath(p: DrawingPrimitive): { d: string; filled: boolean } | null {
  const a = p.attrs, n = (key: string) => Number(a[key]);
  if (p.kind === 'line') return { d: `M${a.x1},${a.y1}L${a.x2},${a.y2}`, filled: false };
  if (p.kind === 'path') return { d: String(a.d), filled: a.fill !== undefined && a.fill !== 'none' };
  if (p.kind === 'polyline' || p.kind === 'polygon') return { d: `M${String(a.points).trim().replaceAll(' ', 'L')}${p.kind === 'polygon' ? 'Z' : ''}`, filled: p.kind === 'polygon' };
  if (p.kind === 'ellipse') return { d: `M${n('cx') - n('rx')},${a.cy}a${a.rx},${a.ry} 0 1,0 ${2 * n('rx')},0a${a.rx},${a.ry} 0 1,0 ${-2 * n('rx')},0`, filled: a.fill !== 'none' };
  if (p.kind === 'rect' || p.kind === 'image') return { d: `M${a.x},${a.y}h${a.width}v${a.height}h${-n('width')}Z`, filled: true };
  if (p.kind === 'text') {
    const font = Number(a.fontSize) || 12, width = Math.max(12, [...(p.text ?? '')].length * font * .6);
    return { d: `M${a.x},${n('y') - font}h${width}v${font + 5}h${-width}Z`, filled: true };
  }
  return null;
}
