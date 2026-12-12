import type { ISeriesPrimitive, IPrimitivePaneView, IPrimitivePaneRenderer, SeriesAttachedParameter, Time, SeriesType } from 'lightweight-charts';
import type { ProjectedCustomScriptDrawing } from '@/lib/customScript-drawings';
type Fill = Extract<ProjectedCustomScriptDrawing, { kind: 'path' }>;
// CustomScript fills/backgrounds belong below price series, even with opaque colors.
// Rendering in the chart also includes them in the native PNG capture.
export class CustomScriptFillPrimitive implements ISeriesPrimitive {
  private fills: Fill[] = [];
  private requestUpdate?: () => void;
  attached(params: SeriesAttachedParameter<Time, SeriesType>) { this.requestUpdate = params.requestUpdate; }
  detached() { this.requestUpdate = undefined; this.fills = []; }
  update(fills: Fill[]) {
    // bgcolor remains the pane background regardless of source call order.
    this.fills = [...fills].sort((a, b) => Number(b.key.includes('/background-')) - Number(a.key.includes('/background-')));
    this.requestUpdate?.();
  }
  private renderer: IPrimitivePaneRenderer = { draw: target => target.useMediaCoordinateSpace(({ context: ctx }) => {
    for (const { points, object: o, gradient } of this.fills) {
      if (!points.length) continue;
      ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
      if (o.curved && points.length > 2) {
        const n = points.length;
        for (let i = 0; i < n; i++) {
          const a = points[(i - 1 + n) % n], b = points[i], c = points[(i + 1) % n], d = points[(i + 2) % n];
          ctx.bezierCurveTo(b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6, c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6, c.x, c.y);
        }
      } else for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.closePath();
      if (gradient) { const paint = ctx.createLinearGradient(0, gradient.top, 0, gradient.bottom); paint.addColorStop(0, gradient.topColor); paint.addColorStop(1, gradient.bottomColor); ctx.fillStyle = paint; }
      else ctx.fillStyle = o.background;
      ctx.fill();
    }
  }) };
  private view: IPrimitivePaneView = { zOrder: () => 'bottom', renderer: () => this.renderer };
  paneViews() { return [this.view]; }
}
