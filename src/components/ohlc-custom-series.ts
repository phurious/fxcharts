import { customSeriesDefaultOptions, type CustomData, type CustomSeriesWhitespaceData, type ICustomSeriesPaneRenderer, type ICustomSeriesPaneView, type PaneRendererCustomData, type Time } from 'lightweight-charts';
type Bar = CustomData<Time> & { open: number; high: number; low: number; close: number; volume: number };
export class OhlcCustomSeries implements ICustomSeriesPaneView<Time, Bar> {
  private data: PaneRendererCustomData<Time, Bar> | null = null;
  constructor(private kind: 'volume-candles' | 'hlc-area' | 'high-low') {}
  update(data: PaneRendererCustomData<Time, Bar>) { this.data = data; }
  defaultOptions() { return { ...customSeriesDefaultOptions, color: '#2962ff' }; }
  priceValueBuilder(bar: Bar) { return [bar.high, bar.low, bar.close]; }
  isWhitespace(bar: Bar | CustomSeriesWhitespaceData<Time>): bar is CustomSeriesWhitespaceData<Time> { return !('close' in bar); }
  destroy() { this.data = null; }
  renderer(): ICustomSeriesPaneRenderer { return { draw: (target, convert) => {
    const data = this.data; if (!data?.visibleRange) return;
    const bars = data.bars.slice(Math.max(0, data.visibleRange.from - 1), Math.min(data.bars.length, data.visibleRange.to + 1));
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      if (this.kind === 'hlc-area') {
        const points = bars.map(bar => ({ x: bar.x, high: convert(bar.originalData.high), low: convert(bar.originalData.low), close: convert(bar.originalData.close) })).filter(point => point.high !== null && point.low !== null && point.close !== null);
        if (!points.length) return;
        for (const [top, bottom, color] of [['high', 'close', '#2962ff25'], ['close', 'low', '#2962ff12']] as const) { ctx.beginPath(); points.forEach((point, index) => index ? ctx.lineTo(point.x, point[top]!) : ctx.moveTo(point.x, point[top]!)); points.toReversed().forEach(point => ctx.lineTo(point.x, point[bottom]!)); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); }
        for (const key of ['high', 'close', 'low'] as const) { ctx.beginPath(); points.forEach((point, index) => index ? ctx.lineTo(point.x, point[key]!) : ctx.moveTo(point.x, point[key]!)); ctx.strokeStyle = key === 'close' ? '#2962ff' : '#2962ff70'; ctx.lineWidth = key === 'close' ? 1.5 : 1; ctx.stroke(); }
        return;
      }
      const maxVolume = bars.reduce((maximum, bar) => Math.max(maximum, bar.originalData.volume), 1);
      for (const bar of bars) {
        const c = bar.originalData, high = convert(c.high), low = convert(c.low), open = convert(c.open), close = convert(c.close);
        if (high === null || low === null || open === null || close === null) continue;
        const color = c.close >= c.open ? '#089981' : '#f23645'; ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1;
        if (this.kind === 'high-low') { const width = Math.max(1, Math.min(8, data.barSpacing * .65)); ctx.fillRect(bar.x - width / 2, high, width, Math.max(1, low - high)); continue; }
        const width = Math.max(1, data.barSpacing * .85 * Math.sqrt(Math.max(0, c.volume) / maxVolume));
        ctx.beginPath(); ctx.moveTo(bar.x, high); ctx.lineTo(bar.x, low); ctx.stroke(); ctx.fillRect(bar.x - width / 2, Math.min(open, close), width, Math.max(1, Math.abs(open - close)));
      }
    });
  } }; }
}
