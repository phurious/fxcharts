'use client';
import { drawingGeometry, type GeometryEnvironment } from '@/lib/drawing-geometry';
import type { Drawing } from '@/lib/types';
import type { Pixel } from '@/lib/drawing-math';
import { primitiveHitPath } from '@/lib/drawing-hit-path';

export function AdvancedDrawing({ drawing, points, environment, interactive = false }: { drawing: Drawing; points: Pixel[]; environment: GeometryEnvironment; interactive?: boolean }) {
  const primitives = drawingGeometry(drawing, points, environment);
  return <>{interactive && primitives.map((p, i) => { const hit = primitiveHitPath(p); return hit ? <path key={`hit-${i}`} data-hit-target d={hit.d} fill={hit.filled ? 'transparent' : 'none'} stroke="transparent" strokeWidth={Math.max(12, (drawing.style?.lineWidth ?? 2) + 8)} style={{ pointerEvents: hit.filled ? 'all' : 'stroke' }} /> : null; })}{primitives.map((p, i) => {
    if (Object.values(p.attrs).some(value => typeof value === 'number' && !Number.isFinite(value))) return null;
    const props = { ...p.attrs, 'data-primitive': p.kind };
    switch (p.kind) {
      case 'line': return <line key={i} {...props} />;
      case 'polyline': return <polyline key={i} {...props} />;
      case 'polygon': return <polygon key={i} {...props} />;
      case 'path': return <path key={i} {...props} />;
      case 'rect': return <rect key={i} {...props} />;
      case 'ellipse': return <ellipse key={i} {...props} />;
      case 'text': return <text key={i} {...props}>{p.text}</text>;
      case 'image': return <image key={i} {...props} />;
      case 'link': return <a key={i} href={String(p.attrs.href)} target="_blank" rel="noopener noreferrer" aria-label="Open linked post" onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}><text {...props} fill="#2962ff" stroke="none" fontSize={12} style={{ cursor: 'pointer' }}>{p.text}</text></a>;
    }
  })}</>;
}
