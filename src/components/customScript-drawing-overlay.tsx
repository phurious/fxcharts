'use client';
import { useId } from 'react';
import type { Ref } from 'react';
import type { ProjectedCustomScriptDrawing } from '@/lib/customScript-drawings';

const dash = (style: string) => style.includes('dashed') ? '6 4' : style.includes('dotted') ? '2 3' : undefined;
const linesOf = (text: string) => text.split(String.fromCharCode(10));
function Table({ drawing }: { drawing: Extract<ProjectedCustomScriptDrawing, { kind: 'table' }> }) {
  const o = drawing.object;
  const widths = Array.from({ length: o.columns }, (_, column) => Math.max(12, ...o.cells.map(row => { const c = row[column]; return !c || c.merged ? 0 : c.width ? c.width / 100 * drawing.width : Math.max(...linesOf(c.text).map(line => line.length)) * c.textSize * .62 + 14; })));
  const heights = o.cells.map(row => Math.max(12, ...row.map(c => !c || c.merged ? 0 : c.height ? c.height / 100 * drawing.paneHeight : linesOf(c.text).length * c.textSize * 1.3 + 10)));
  const width = widths.reduce((sum, v) => sum + v, 0), height = heights.reduce((sum, v) => sum + v, 0);
  const x = o.position.endsWith('right') ? drawing.width - width - 4 : o.position.endsWith('center') ? (drawing.width - width) / 2 : 4;
  const y = o.position.startsWith('bottom') ? drawing.paneHeight - height - 4 : o.position.startsWith('middle') ? (drawing.paneHeight - height) / 2 : 4;
  return <g transform={'translate(' + x + ' ' + y + ')'}><rect width={width} height={height} fill={o.background} stroke={o.frameColor} strokeWidth={o.frameWidth} />{o.cells.flatMap((row, r) => row.map((c, column) => {
    if (!c || c.merged) return null;
    const merge = o.merges.find(m => m.startCol === column && m.startRow === r);
    const cx = widths.slice(0, column).reduce((sum, v) => sum + v, 0), cy = heights.slice(0, r).reduce((sum, v) => sum + v, 0);
    const cw = widths.slice(column, (merge?.endCol ?? column) + 1).reduce((sum, v) => sum + v, 0), ch = heights.slice(r, (merge?.endRow ?? r) + 1).reduce((sum, v) => sum + v, 0);
    const tx = c.textHAlign === 'left' ? cx + 7 : c.textHAlign === 'right' ? cx + cw - 7 : cx + cw / 2;
    const lines = linesOf(c.text), textHeight = lines.length * c.textSize * 1.3;
    const ty = c.textVAlign === 'top' ? cy + c.textSize + 5 : c.textVAlign === 'bottom' ? cy + ch - textHeight + c.textSize - 5 : cy + (ch - textHeight) / 2 + c.textSize;
    return <g key={r + '/' + column} data-customScript-table-cell={r + '/' + column} style={c.tooltip ? { pointerEvents: 'auto' } : undefined}>{c.tooltip && <title>{c.tooltip}</title>}<rect x={cx} y={cy} width={cw} height={ch} fill={c.background} stroke={o.borderColor} strokeWidth={o.borderWidth} /><svg x={cx} y={cy} width={cw} height={ch} overflow="hidden"><text x={tx - cx} y={ty - cy} fill={c.textColor} fontSize={c.textSize} fontFamily={c.fontFamily} fontWeight={c.bold ? 700 : 400} fontStyle={c.italic ? 'italic' : 'normal'} textAnchor={c.textHAlign === 'left' ? 'start' : c.textHAlign === 'right' ? 'end' : 'middle'}>{lines.map((line, index) => <tspan key={index} x={tx - cx} dy={index ? c.textSize * 1.3 : 0}>{line}</tspan>)}</text></svg></g>;
  }))}</g>;
}
function Drawing({ drawing, clip }: { drawing: ProjectedCustomScriptDrawing; clip: string }) {
  if (drawing.kind === 'table') return <Table drawing={drawing} />;
  if (drawing.kind === 'path') {
    const { points, object: o, gradient } = drawing;
    if (!points.length) return null;
    let path = 'M' + points[0].x + ',' + points[0].y;
    if (o.curved && points.length > 2) {
      const n = points.length, count = o.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        const a = points[o.closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = points[i], c = points[(i + 1) % n], d = points[o.closed ? (i + 2) % n : Math.min(n - 1, i + 2)];
        path += 'C' + (b.x + (c.x - a.x) / 6) + ',' + (b.y + (c.y - a.y) / 6) + ' ' + (c.x - (d.x - b.x) / 6) + ',' + (c.y - (d.y - b.y) / 6) + ' ' + c.x + ',' + c.y;
      }
    } else for (const at of points.slice(1)) path += 'L' + at.x + ',' + at.y;
    if (o.closed) path += 'Z';
    return <>{gradient && !o.canvasFill && <defs><linearGradient id={clip + '-gradient'} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={gradient.top} y2={gradient.bottom}><stop offset="0" stopColor={gradient.topColor} /><stop offset="1" stopColor={gradient.bottomColor} /></linearGradient></defs>}<path d={path} fill={o.canvasFill ? 'transparent' : gradient ? 'url(#' + clip + '-gradient)' : o.background} stroke={o.color} strokeWidth={o.width} strokeDasharray={dash(o.style)} /></>;
  }
  if (drawing.kind === 'line') {
    const { object: o, a, b } = drawing;
    const arrow = (point: typeof a, angle: number) => <path d="M-7,-4L0,0L-7,4" fill="none" stroke={o.color} strokeWidth={o.width} transform={'translate(' + point.x + ' ' + point.y + ') rotate(' + angle + ')'} />;
    const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    return <><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={o.color} strokeWidth={o.width} strokeDasharray={dash(o.style)} />{['style_arrow_left', 'style_arrow_both'].includes(o.style) && arrow(a, angle + 180)}{['style_arrow_right', 'style_arrow_both'].includes(o.style) && arrow(b, angle)}</>;
  }
  if (drawing.kind === 'box') {
    const { object: o, a, b } = drawing;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y);
    const available = Math.max(1, Math.floor((width - 10) / (o.textSize * .6)));
    const lines = linesOf(o.text).flatMap(line => o.textWrap && line.length > available ? Array.from({ length: Math.ceil(line.length / available) }, (_, i) => line.slice(i * available, (i + 1) * available)) : [line]);
    const tx = o.textHAlign === 'left' ? x + 5 : o.textHAlign === 'right' ? x + width - 5 : x + width / 2;
    const lineHeight = o.textSize * 1.3, textHeight = lines.length * lineHeight;
    const ty = o.textVAlign === 'top' ? y + 4 : o.textVAlign === 'bottom' ? y + height - textHeight - 4 : y + (height - textHeight) / 2;
    return <><rect x={x} y={y} width={width} height={height} fill={o.background} stroke={o.borderColor} strokeWidth={o.borderWidth} strokeDasharray={dash(o.borderStyle)} /><defs><clipPath id={clip}><rect x={x} y={y} width={width} height={height} /></clipPath></defs><text clipPath={'url(#' + clip + ')'} x={tx} y={ty + o.textSize} textAnchor={o.textHAlign === 'left' ? 'start' : o.textHAlign === 'right' ? 'end' : 'middle'} fill={o.textColor} fontSize={o.textSize} fontFamily={o.fontFamily} fontWeight={o.bold ? 700 : 400} fontStyle={o.italic ? 'italic' : 'normal'}>{lines.map((line, i) => <tspan key={i} x={tx} dy={i ? lineHeight : 0}>{line}</tspan>)}</text></>;
  }
  const { object: o, point: p } = drawing;
  const text = linesOf(o.text), width = Math.max(o.size + 8, Math.max(...text.map(line => line.length)) * o.size * .6 + 12), height = Math.max(o.size + 8, text.length * o.size * 1.3 + 8);
  let x = p.x - width / 2, y = p.y - height / 2;
  const shape = o.style.replace('style_', '');
  if (shape.includes('label_down') || shape.includes('label_lower')) y = p.y - height - 7;
  if (shape.includes('label_up') && !shape.includes('label_upper') || shape.includes('label_upper')) y = p.y + 7;
  if (shape.includes('label_left') || shape.includes('_left')) x = p.x + 7;
  if (shape.includes('label_right') || shape.includes('_right')) x = p.x - width - 7;
  const half = Math.max(6, o.size * .65);
  let background;
  if (shape === 'none' || shape === 'text_outline') background = null;
  else if (shape === 'circle') background = <ellipse cx={p.x} cy={p.y} rx={width / 2} ry={height / 2} fill={o.color} />;
  else if (shape === 'diamond') background = <polygon points={[p.x, p.y - height / 2, p.x + width / 2, p.y, p.x, p.y + height / 2, p.x - width / 2, p.y].join(' ')} fill={o.color} />;
  else if (shape.includes('triangle') || shape.includes('arrow')) background = <polygon points={shape.includes('down') ? [p.x - half, p.y - half, p.x + half, p.y - half, p.x, p.y + half].join(' ') : [p.x - half, p.y + half, p.x + half, p.y + half, p.x, p.y - half].join(' ')} fill={o.color} />;
  else if (shape === 'cross' || shape === 'xcross') background = <path d={shape === 'cross' ? 'M' + (p.x - half) + ',' + p.y + 'h' + half * 2 + 'M' + p.x + ',' + (p.y - half) + 'v' + half * 2 : 'M' + (p.x - half) + ',' + (p.y - half) + 'l' + half * 2 + ',' + half * 2 + 'M' + (p.x - half) + ',' + (p.y + half) + 'l' + half * 2 + ',' + -half * 2} stroke={o.color} strokeWidth={2} />;
  else background = <><rect x={x} y={y} width={width} height={height} rx={shape === 'square' ? 0 : 3} fill={o.color} />{shape.startsWith('label_') && shape !== 'label_center' && <polygon points={[p.x, p.y, Math.max(x + 3, Math.min(x + width - 3, p.x - 4)), y > p.y ? y : y + height, Math.max(x + 3, Math.min(x + width - 3, p.x + 4)), y > p.y ? y : y + height].join(' ')} fill={o.color} />}</>;
  const tx = o.textAlign === 'left' ? x + 6 : o.textAlign === 'right' ? x + width - 6 : x + width / 2;
  return <>{o.tooltip && <title>{o.tooltip}</title>}{background}<text x={tx} y={y + o.size + 4} textAnchor={o.textAlign === 'left' ? 'start' : o.textAlign === 'right' ? 'end' : 'middle'} fill={o.textColor} fontSize={o.size} fontFamily={o.fontFamily} fontWeight={o.bold ? 700 : 400} fontStyle={o.italic ? 'italic' : 'normal'}>{text.map((line, i) => <tspan key={i} x={tx} dy={i ? o.size * 1.3 : 0}>{line}</tspan>)}</text></>;
}

export function CustomScriptDrawingOverlay({ drawings, width, height, svgRef }: { drawings: ProjectedCustomScriptDrawing[]; width: number; height: number; svgRef?: Ref<SVGSVGElement> }) {
  const id = useId().replaceAll(':', '-');
  return <svg ref={svgRef} className="indicator-overlay customScript-drawing-overlay" width={width} height={height} viewBox={'0 0 ' + width + ' ' + height} aria-label="CustomScript script drawings" style={{ pointerEvents: 'none', fontFamily: '-apple-system, system-ui, sans-serif' }}>
    {drawings.map((drawing, index) => <g key={drawing.key} data-customScript-drawing-kind={drawing.kind} data-customScript-object-id={drawing.key} data-pane-top={drawing.paneTop} data-anchor-x={drawing.kind === 'label' || drawing.kind === 'table' ? drawing.point.x : drawing.kind === 'path' ? drawing.points[0]?.x : drawing.a.x} data-anchor-y={drawing.kind === 'label' || drawing.kind === 'table' ? drawing.point.y : drawing.kind === 'path' ? drawing.points[0]?.y : drawing.a.y} style={drawing.kind === 'label' && drawing.object.tooltip ? { pointerEvents: 'auto' } : undefined}>
      <defs><clipPath id={id + '-pane-' + index}><rect y={drawing.paneTop} width={drawing.width} height={drawing.paneHeight} /></clipPath></defs>
      <g clipPath={'url(#' + id + '-pane-' + index + ')'}><g transform={'translate(0 ' + drawing.paneTop + ')'}><Drawing drawing={drawing} clip={id + '-box-' + index} /></g></g>
    </g>)}
  </svg>;
}
