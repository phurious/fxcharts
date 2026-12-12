import type { ISeriesPrimitive, ISeriesPrimitiveAxisView, SeriesAttachedParameter, SeriesType, Time } from 'lightweight-charts';
type Label = { price: number; text: string; color: string };

/** A native price-axis label also included in chart screenshots. */
export class CandleCountdownPrimitive implements ISeriesPrimitive {
  private attachedTo?: SeriesAttachedParameter<Time, SeriesType>;
  private label: Label | null = null;
  attached(params: SeriesAttachedParameter<Time, SeriesType>) { this.attachedTo = params; }
  detached() { this.attachedTo = undefined; this.label = null; }
  update(label: Label | null) { this.label = label; this.attachedTo?.requestUpdate(); }
  coordinate(): number | null {
    if (!this.label || !this.attachedTo) return null;
    const y = this.attachedTo.series.priceToCoordinate(this.label.price);
    const height = this.attachedTo.chart.panes()[0]?.getHeight() ?? 0;
    if (y === null || y < 9 || y + 27 > height) return null;
    return y + 18;
  }
  private view: ISeriesPrimitiveAxisView = {
    coordinate: () => -1e6,
    fixedCoordinate: () => this.coordinate() ?? undefined,
    text: () => this.label?.text ?? '',
    textColor: () => '#ffffff',
    backColor: () => '#000000',
    tickVisible: () => false,
    visible: () => this.coordinate() !== null,
  };
  private views = [this.view];
  priceAxisViews() { return this.views; }
}
