export type DrawingFamily = 'trends' | 'fibonacci' | 'patterns' | 'forecasting' | 'shapes' | 'annotations' | 'icons';
export type DrawingSpec = { name: string; points: number; family: DrawingFamily; hint: string; placement: 'clicks' | 'stroke' | 'path'; data?: 'range' | 'anchor' | 'copy'; text?: boolean };
function spec(name: string, points: number, family: DrawingFamily, hint?: string, extra: Partial<DrawingSpec> = {}): DrawingSpec {
  return { name, points, family, hint: hint ?? (points === 1 ? 'Click to place' : `Click ${points} anchors in order`), placement: 'clicks', ...extra };
}

// Stable IDs are persisted drawing types; old IDs are deliberately retained.
export const DRAWING_CATALOG = {
  trend: spec('Trend line', 2, 'trends', 'Click the start and end points'),
  ray: spec('Ray', 2, 'trends', 'Click the origin and direction point'),
  'info-line': spec('Info line', 2, 'trends'),
  'extended-line': spec('Extended line', 2, 'trends'),
  'trend-angle': spec('Trend angle', 2, 'trends'),
  horizontal: spec('Horizontal line', 1, 'trends', 'Click a price level'),
  'horizontal-ray': spec('Horizontal ray', 1, 'trends'),
  vertical: spec('Vertical line', 1, 'trends', 'Click a time position'),
  crossline: spec('Crossline', 1, 'trends'),
  channel: spec('Parallel channel', 3, 'trends', 'Click the start corner, a direction point, then the opposite end corner'),
  regression: spec('Regression trend', 2, 'trends', 'Click the start and end of the regression range', { data: 'range' }),
  'flat-channel': spec('Flat top/bottom', 3, 'trends', 'Click the flat price level, then both endpoints of the sloping boundary'),
  'disjoint-channel': spec('Disjoint channel', 4, 'trends', 'Click both endpoints of the first boundary, then both of the second'),
  pitchfork: spec('Pitchfork', 3, 'trends', 'Click the pivot, then the two channel extremes'),
  'inside-pitchfork': spec('Inside pitchfork', 3, 'trends'),
  'schiff-pitchfork': spec('Schiff pitchfork', 3, 'trends'),
  'modified-schiff-pitchfork': spec('Modified Schiff pitchfork', 3, 'trends'),
  fib: spec('Fibonacci retracement', 2, 'fibonacci', 'Click the low/high anchors'),
  'fib-extension': spec('Fibonacci extension', 3, 'fibonacci', 'Click the start, end and retracement anchors'),
  'fib-channel': spec('Fib channel', 3, 'fibonacci', 'Click the start corner, a direction point, then the opposite end corner'),
  'fib-timezone': spec('Fib time zone', 2, 'fibonacci'),
  'fib-fan': spec('Fib speed resistance fan', 2, 'fibonacci'),
  'fib-time': spec('Trend-based fib time', 3, 'fibonacci'),
  'fib-circles': spec('Fib circles', 2, 'fibonacci'),
  'fib-spiral': spec('Fib spiral', 2, 'fibonacci'),
  'fib-arcs': spec('Fib speed resistance arcs', 2, 'fibonacci'),
  'fib-wedge': spec('Fib wedge', 3, 'fibonacci', 'Click the center, first radial point, then the wedge boundary'),
  pitchfan: spec('Pitchfan', 3, 'fibonacci'),
  'gann-box': spec('Gann box', 2, 'fibonacci'),
  'gann-square-fixed': spec('Gann square fixed', 2, 'fibonacci', 'Click the origin and time extent; set price units per bar in settings'),
  'gann-square': spec('Gann square', 2, 'fibonacci'),
  'gann-fan': spec('Gann fan', 2, 'fibonacci', 'Click the origin and direction; configure price units per bar in settings'),
  xabcd: spec('XABCD pattern', 5, 'patterns', 'Click X, A, B, C and D; leg ratios are calculated'),
  cypher: spec('Cypher pattern', 5, 'patterns', 'Click X, A, B, C and D; leg ratios are calculated'),
  'head-shoulders': spec('Head and shoulders', 7, 'patterns', 'Click the seven successive head-and-shoulders pivots'),
  abcd: spec('ABCD pattern', 4, 'patterns'),
  'triangle-pattern': spec('Triangle pattern', 4, 'patterns', 'Click four alternating highs/lows'),
  'three-drives': spec('Three drives pattern', 7, 'patterns'),
  'elliott-impulse': spec('Elliott impulse wave', 6, 'patterns', 'Click 0, 1, 2, 3, 4 and 5'),
  'elliott-correction': spec('Elliott correction wave', 4, 'patterns', 'Click 0, A, B and C'),
  'elliott-triangle': spec('Elliott triangle wave', 6, 'patterns', 'Click 0, A, B, C, D and E'),
  'elliott-double': spec('Elliott double combination', 4, 'patterns', 'Click 0, W, X and Y'),
  'elliott-triple': spec('Elliott triple combination', 6, 'patterns', 'Click 0, W, X, Y, X and Z'),
  'cyclic-lines': spec('Cyclic lines', 2, 'patterns', 'Click the start/end boundaries; cycles stay inside that span'),
  'time-cycles': spec('Time cycles', 2, 'patterns', 'Click the start/end points; cycles connect those points'),
  'sine-line': spec('Sine line', 2, 'patterns', 'Click the start/end points; the wave connects those points'),
  'long-position': spec('Long position', 3, 'forecasting', 'Click entry, stop below entry, then target above entry'),
  'short-position': spec('Short position', 3, 'forecasting', 'Click entry, stop above entry, then target below entry'),
  forecast: spec('Position forecast', 2, 'forecasting', 'Click the current and forecast endpoint'),
  'bars-pattern': spec('Bars pattern', 3, 'forecasting', 'Click the source start/end, then the destination anchor', { data: 'copy' }),
  'ghost-feed': spec('Ghost feed', 3, 'forecasting', 'Click the projected start, intermediate pivot and final endpoint'),
  sector: spec('Sector', 3, 'forecasting', 'Click the center and two radial boundaries'),
  'anchored-vwap': spec('Anchored VWAP', 1, 'forecasting', 'Click the first candle of the volume-weighted calculation', { data: 'anchor' }),
  'fixed-volume-profile': spec('Fixed range volume profile', 2, 'forecasting', 'Click the range start/end; OHLCV-estimated profile', { data: 'range' }),
  'anchored-volume-profile': spec('Anchored volume profile', 1, 'forecasting', 'Click the first candle; OHLCV-estimated profile extends through loaded bars', { data: 'anchor' }),
  'price-range': spec('Price range', 2, 'forecasting'),
  'date-range': spec('Date range', 2, 'forecasting'),
  measure: spec('Price and time range', 2, 'forecasting'),
  brush: spec('Brush', 0, 'shapes', 'Drag to draw a freehand stroke', { placement: 'stroke' }),
  highlighter: spec('Highlighter', 0, 'shapes', 'Drag to highlight an area', { placement: 'stroke' }),
  arrow: spec('Arrow', 2, 'shapes', 'Click the start and arrow tip'),
  'arrow-marker': spec('Arrow marker', 2, 'shapes'),
  'arrow-up': spec('Arrow mark up', 1, 'shapes'),
  'arrow-down': spec('Arrow mark down', 1, 'shapes'),
  'arrow-left': spec('Arrow mark left', 1, 'shapes'),
  'arrow-right': spec('Arrow mark right', 1, 'shapes'),
  rectangle: spec('Rectangle', 2, 'shapes', 'Click two opposite corners'),
  'rotated-rectangle': spec('Rotated rectangle', 3, 'shapes', 'Click the start corner, a rotation direction point, then the opposite end corner'),
  path: spec('Path', 0, 'shapes', 'Click successive vertices; Enter or double-click finishes', { placement: 'path' }),
  circle: spec('Circle', 2, 'shapes', 'Click the center, then a radius point'),
  ellipse: spec('Ellipse', 2, 'shapes', 'Click two opposite corners'),
  polyline: spec('Polyline', 0, 'shapes', 'Click successive vertices; Enter or double-click finishes', { placement: 'path' }),
  triangle: spec('Triangle', 3, 'shapes', 'Click three triangle vertices'),
  arc: spec('Arc', 3, 'shapes', 'Click the start, a point on the arc, then the end'),
  curve: spec('Curve', 3, 'shapes', 'Click the start, a curve control point, then the end'),
  'double-curve': spec('Double curve', 4, 'shapes', 'Click the start, two control points, then the end'),
  text: spec('Text', 1, 'annotations', 'Click to place text, then edit it', { text: true }),
  note: spec('Note', 1, 'annotations', 'Click to place a note', { text: true }),
  'price-note': spec('Price note', 2, 'annotations', 'Click the price anchor, then the note position', { text: true }),
  pin: spec('Pin', 1, 'annotations', undefined, { text: true }),
  table: spec('Table', 1, 'annotations', 'Click to place; edit cells in drawing settings'),
  callout: spec('Callout', 2, 'annotations', 'Click the callout anchor, then the text position', { text: true }),
  comment: spec('Comment', 1, 'annotations', undefined, { text: true }),
  'price-label': spec('Price label', 1, 'annotations', 'Click a price to label'),
  signpost: spec('Signpost', 1, 'annotations', undefined, { text: true }),
  'flag-mark': spec('Flag mark', 1, 'annotations'),
  image: spec('Image', 2, 'annotations', 'Click two corners, then upload a raster image in settings'),
  'linked-post': spec('Post', 1, 'annotations', 'Click to place a linked card; enter the post URL in settings', { text: true }),
  idea: spec('Idea note', 1, 'annotations', 'Click to place a chart idea note', { text: true }),
  icon: spec('Icon', 1, 'icons', 'Click to place the selected icon'),
  emoji: spec('Emoji', 1, 'icons', 'Choose an emoji, then click to place it'),
};

export const FAMILY_NAMES: Record<DrawingFamily, string> = { trends: 'Trend tools', fibonacci: 'Fibonacci and Gann tools', patterns: 'Patterns', forecasting: 'Forecasting and measurement tools', shapes: 'Geometric shapes', annotations: 'Annotation tools', icons: 'Icon annotations' };

export function drawingSection(id: keyof typeof DRAWING_CATALOG) {
  const family = DRAWING_CATALOG[id].family;
  if (family === 'trends') return id.includes('pitchfork') ? 'Pitchforks' : ['channel', 'regression', 'flat-channel', 'disjoint-channel'].includes(id) ? 'Channels' : 'Lines';
  if (family === 'fibonacci') return id.startsWith('gann-') ? 'Gann' : 'Fibonacci';
  if (family === 'patterns') return id.startsWith('elliott-') ? 'Elliott waves' : ['cyclic-lines', 'time-cycles', 'sine-line'].includes(id) ? 'Cycles' : 'Chart patterns';
  if (family === 'forecasting') return id.includes('volume-profile') || id === 'anchored-vwap' ? 'Volume-based' : ['price-range', 'date-range', 'measure'].includes(id) ? 'Measurers' : 'Forecasting';
  if (family === 'shapes') return ['brush', 'highlighter'].includes(id) ? 'Brushes' : id.startsWith('arrow') ? 'Arrows' : 'Shapes';
  if (family === 'annotations') return ['image', 'linked-post', 'idea'].includes(id) ? 'Content' : 'Text and notes';
  return 'Icons';
}
export function drawingMenuName(id: keyof typeof DRAWING_CATALOG) {
  const names: Partial<Record<keyof typeof DRAWING_CATALOG, string>> = { trend: 'Trendline', fib: 'Fib retracement', 'fib-extension': 'Trend-based fib extension', 'elliott-impulse': 'Elliott impulse wave (1·2·3·4·5)', 'elliott-correction': 'Elliott correction wave (A·B·C)', 'elliott-triangle': 'Elliott triangle wave (A·B·C·D·E)', 'elliott-double': 'Elliott double combo wave (W·X·Y)', 'elliott-triple': 'Elliott triple combo wave (W·X·Y·X·Z)', measure: 'Date and price range' };
  return names[id] ?? DRAWING_CATALOG[id].name;
}
