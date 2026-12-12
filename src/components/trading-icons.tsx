'use client';
import { forwardRef } from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';
import type { DrawingType } from '@/lib/types';
import { DRAWING_CATALOG } from '@/lib/drawing-catalog';

// Consistent 24px, thin-stroke glyphs traced from the supplied UI reference.
function glyph(name: string, content: React.ReactNode): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, LucideProps>(({ size = 24, strokeWidth = 1.3, ...props }, ref) => <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>{content}</svg>);
  Icon.displayName = name; return Icon;
}
export const ChartBarsIcon = glyph('ChartBarsIcon', <><path d="M5 2v20M15 2v20M21 5v14" /><rect x={2.5} y={7} width={5} height={10} fill="white" /><rect x={12.5} y={4} width={5} height={9} fill="white" /></>);
export const CrossCursorIcon = glyph('CrossCursorIcon', <path d="M12 1v8m0 6v8M1 12h8m6 0h8" />);
export const DotCursorIcon = glyph('DotCursorIcon', <circle cx={12} cy={12} r={3} fill="currentColor" stroke="none" />);
export const DemonstrationCursorIcon = glyph('DemonstrationCursorIcon', <><circle cx={12} cy={12} r={11} /><path d="m8 5 9 8-5 1-3 5L8 5Z" /></>);
export const TrendToolIcon = glyph('TrendToolIcon', <><path d="m5 19 14-14" /><circle cx={4} cy={20} r={2} /><circle cx={20} cy={4} r={2} /></>);
export const FibonacciToolIcon = glyph('FibonacciToolIcon', <><path d="M3 4h14M20 9H3M3 14h17M7 19h13" /><circle cx={19} cy={4} r={2} /><circle cx={4} cy={19} r={2} /></>);
export const PatternToolIcon = glyph('PatternToolIcon', <><path d="m4 19 3-13 6 8 5-7 3 12M7 6l11 1M4 19l9-5 8 5" />{[[4,19],[7,6],[13,14],[18,7],[21,19]].map(([x,y]) => <circle key={x} cx={x} cy={y} r={1.5} fill="white" />)}</>);
export const PositionToolIcon = glyph('PositionToolIcon', <><circle cx={3} cy={3} r={1.5} /><circle cx={3} cy={21} r={1.5} /><path d="M5 3h17M5 21h17M9 15h13M10 7v5h4" /></>);
export const BrushToolIcon = glyph('BrushToolIcon', <><path d="M1 22c4-3 4-10 8-11 4-2 9 2 8 6-1 5-7 5-16 5Zm14-14 3 3 6-7" /></>);
export const TextToolIcon = glyph('TextToolIcon', <path d="M4 7V3h16v4M12 3v18M7 21h10" />);
export const SymbolToolIcon = glyph('SymbolToolIcon', <><circle cx={12} cy={12} r={10} /><path d="M8 8v1m8-1v1m-9 5q5 7 10 0" /></>);
export const RangeToolIcon = glyph('RangeToolIcon', <path d="M3 2v20M21 2v20m-9-15 5 5-5 5-5-5 5-5Zm-9 5h4m10 0h4" />);
export const RulerToolIcon = glyph('RulerToolIcon', <><path d="m2 17 15-15 5 5L7 22l-5-5Z" /><path d="m5 14 2 2m1-5 3 3m0-6 2 2m1-5 3 3" /></>);
export const MagnetToolIcon = glyph('MagnetToolIcon', <><path d="M6 21V10a6 6 0 0 1 12 0v11h-4V10a2 2 0 0 0-4 0v11H6Z" /><path d="M6 17h4m4 0h4" /></>);
export const StrongMagnetIcon = glyph('StrongMagnetIcon', <><path d="M6 17V8a6 6 0 0 1 12 0v9h-4V8a2 2 0 0 0-4 0v9H6Zm0-4h4m4 0h4M7 20l-1 2 2 1m9-3 1 2-2 1" /></>);
export const KeepDrawingIcon = glyph('KeepDrawingIcon', <><path d="m3 15 12-12 5 5L8 20l-6 2 1-7Zm9-9 5 5" /><rect x={15} y={16} width={7} height={6} rx={1} /><path d="M17 16v-2a2 2 0 0 1 4 0v2" /></>);
export const UnlockedToolIcon = glyph('UnlockedToolIcon', <><rect x={5} y={10} width={14} height={12} rx={2} /><path d="M8 10V6a4 4 0 0 1 8-1M12 15v2" /></>);
export const LockedToolIcon = glyph('LockedToolIcon', <><rect x={5} y={10} width={14} height={12} rx={2} /><path d="M8 10V6a4 4 0 0 1 8 0v4M12 15v2" /></>);
export const HideToolIcon = glyph('HideToolIcon', <><path d="M1 10q11-14 22 0-11 14-22 0Zm14 12c1-4 1-5 4-5m0 0 3-3" /><circle cx={12} cy={10} r={3} /></>);
export const DeleteToolIcon = glyph('DeleteToolIcon', <><path d="M3 5h18M8 5V2h8v3M5 5l1 17h12l1-17" /></>);
export const IndicatorsIcon = glyph('IndicatorsIcon', <><path d="m2 8 6-5 5 4 8-6" /><path d="M2 22h4v-8H2Zm7 0h4V11H9Zm7 0h4V8h-4Z" /></>);
export const AlertCreateIcon = glyph('AlertCreateIcon', <><path d="M6 2 3 5m16-3 3 3M8 19l-2 3m12-3 2 3M13 6v6h5" /><path d="M7 6a8 8 0 1 1-2 9M4 8v8m-3-4h6" /></>);
export const QuickSettingsIcon = glyph('QuickSettingsIcon', <><path d="M8 3a9 9 0 1 0 12 13M14 2l-6 10h5l-1 9 8-13h-6l1-6Z" /><path d="m19 19 3 3" /></>);
export const ReplayIcon = glyph('ReplayIcon', <><path d="m11 5-8 7 8 7V5Zm10 0-8 7 8 7V5Z" /></>);
export const SettingsHexIcon = glyph('SettingsHexIcon', <><path d="m6 3-5 9 5 9h12l5-9-5-9H6Z" /><circle cx={12} cy={12} r={4} /></>);
export const FullscreenIcon = glyph('FullscreenIcon', <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />);
export const IdeaIcon = glyph('IdeaIcon', <><path d="M8 16c0-3-3-4-3-8a7 7 0 0 1 14 0c0 4-3 5-3 8M8 19h8m-6 3h4" /><path d="M18 4v6m-3-3h6" /></>);
export const WatchlistIcon = glyph('WatchlistIcon', <><path d="M4 2h16v21l-8-4-8 4V2Z" /><path d="M7 6h10M7 10h10M7 14h7" /></>);
export const LayersIcon = glyph('LayersIcon', <><path d="m2 8 10-6 10 6-10 6-10-6Zm0 6 10 6 10-6" /></>);
export const StarPanelIcon = glyph('StarPanelIcon', <path d="m12 1 3 8 8 3-8 3-3 8-3-8-8-3 8-3 3-8Z" />);
export const TargetPanelIcon = glyph('TargetPanelIcon', <><circle cx={11} cy={13} r={9} /><circle cx={11} cy={13} r={4} /><path d="m11 13 11-11m-5 0h5v5" /></>);
export const MountainPanelIcon = glyph('MountainPanelIcon', <><path d="m2 20 8-12 4 5 3-9 6 16H2Zm3-5 5-3 4 4" /></>);
export const MountainClockIcon = glyph('MountainClockIcon', <><path d="m2 14 8-12 8 12H2Zm3-5 5-3 3 5" /><circle cx={17} cy={18} r={5} /><path d="M17 15v3h3" /></>);
export const CalendarPanelIcon = glyph('CalendarPanelIcon', <><rect x={2} y={4} width={20} height={18} rx={2} /><path d="M7 1v6m10-6v6M2 9h20" /></>);
export const AppsPanelIcon = glyph('AppsPanelIcon', <>{[5,11,17].flatMap(x=>[5,11,17].map(y=><rect key={`${x}-${y}`} x={x} y={y} width={3} height={3} rx={.3} fill="currentColor" stroke="none" />))}</>);

// Flyout glyphs have their own geometry rather than repeating the family icon.
function nodes(points: number[][], closed = false) {
  return <>{closed ? <polygon points={points.map(p => p.join(',')).join(' ')} /> : <polyline points={points.map(p => p.join(',')).join(' ')} />}{points.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.7} fill="var(--drawing-icon-fill, white)" />)}</>;
}
function DrawingSymbol({ id }: { id: DrawingType }) {
  const family = DRAWING_CATALOG[id].family;
  if (id === 'trend') return nodes([[3,21],[21,3]]);
  if (id === 'ray') return <>{nodes([[3,21],[11,13]])}<path d="m11 13 12-12" /></>;
  if (id === 'extended-line') return <>{nodes([[7,17],[16,8]])}<path d="m1 23 6-6M16 8l7-7" /></>;
  if (id === 'info-line') return <>{nodes([[3,19],[20,2]])}<rect x={14} y={17} width={9} height={6} rx={1} /></>;
  if (id === 'trend-angle') return <>{nodes([[3,21],[21,3]])}<path d="M3 21h20m-14 0a6 6 0 0 0-2-4" /></>;
  if (id === 'horizontal' || id === 'horizontal-ray') return <><path d={id === 'horizontal' ? 'M1 12h22' : 'M4 12h19'} /><circle cx={id === 'horizontal' ? 12 : 3} cy={12} r={1.7} fill="white" /></>;
  if (id === 'vertical') return <><path d="M12 1v22" /><circle cx={12} cy={12} r={1.7} fill="white" /></>;
  if (id === 'crossline') return <><path d="M12 1v22M1 12h22" /><circle cx={12} cy={12} r={1.7} fill="white" /></>;
  if (['channel', 'regression', 'flat-channel', 'disjoint-channel'].includes(id)) return <>{nodes([[3,14],[20,4]])}{nodes([[3,22],[20,id === 'flat-channel' ? 22 : id === 'disjoint-channel' ? 20 : 12]])}{id === 'regression' && <><path d="m3 18 17-10M3 14v8m17-18v8" /></>}</>;
  if (id.includes('pitchfork')) return <>{nodes([[3,13],[8,5],[15,19]])}<path d="m3 13 12-12m-7 4 8 9 7-7m-8 12 8-8m-17-5 14-6" />{id === 'schiff-pitchfork' && <path d="M4 19h11" />}{id === 'modified-schiff-pitchfork' && <path d="m3 13 12 6" />}{id === 'inside-pitchfork' && <path d="m3 22 8-19" />}</>;
  if (id === 'fib') return <FibonacciToolIcon />;
  if (id === 'fib-extension') return <>{nodes([[3,10],[3,18],[20,2]])}<path d="M4 15h19M4 19h19M4 23h19" /></>;
  if (id === 'fib-channel') return <>{nodes([[3,10],[21,2]])}{nodes([[3,17],[21,9]])}<path d="m3 23 18-8" /></>;
  if (id === 'fib-timezone' || id === 'fib-time') return <>{nodes(id === 'fib-timezone' ? [[4,8],[12,17]] : [[2,6],[6,19],[12,19]])}<path d="M4 1v22m8-22v22m5-22v22m5-22v22" /></>;
  if (['fib-fan', 'pitchfan', 'gann-fan'].includes(id)) return <>{nodes([[3,21],[15,8]])}<path d="M3 21V1m0 20L8 1M3 21 18 1M3 21l20-12M3 21l20-5M3 21h20" /></>;
  if (id.startsWith('gann-')) return <>{nodes([[2,22],[22,2]])}<path d="M2 2h20v20H2V2Zm7 0v20m6-20v20M2 9h20M2 15h20" />{id !== 'gann-box' && <path d="M2 2l20 20M2 22 15 2M2 22l20-7" />}</>;
  if (id === 'fib-circles') return <><circle cx={12} cy={12} r={10} /><circle cx={12} cy={12} r={7} /><circle cx={12} cy={12} r={4} />{nodes([[5,20],[20,5]])}</>;
  if (id === 'fib-arcs') return <><path d="M1 9a11 11 0 0 0 22 0M4 9a8 8 0 0 0 16 0M7 9a5 5 0 0 0 10 0" />{nodes([[12,8],[12,21]])}</>;
  if (id === 'fib-spiral') return <><path d="M2 5c10-11 24 4 16 14-8 9-21-3-13-11 6-6 15 3 9 8-4 3-9-4-5-5 3-1 4 3 1 3" />{nodes([[17,6]])}</>;
  if (id === 'fib-wedge') return <>{nodes([[3,3],[3,22],[22,22]], true)}<path d="M3 7a15 15 0 0 1 15 15M3 12a10 10 0 0 1 10 10M3 17a5 5 0 0 1 5 5" /></>;
  if (id === 'xabcd' || id === 'cypher') return <>{nodes([[2,22],[6,3],[11,13],[18,5],[22,21]])}<path d="m2 22 9-9 11 8M6 3l12 2" />{id === 'cypher' && <text x={5} y={20} stroke="none" fill="currentColor" fontSize={9}>C</text>}</>;
  if (id === 'head-shoulders') return <>{nodes([[1,21],[5,9],[9,17],[13,2],[17,17],[21,9],[24,21]])}<path d="M3 17h20" /></>;
  if (id === 'abcd' || id === 'triangle-pattern') return nodes(id === 'abcd' ? [[3,5],[20,3],[21,20],[1,22]] : [[2,1],[3,23],[20,12],[8,5]], true);
  if (id === 'three-drives') return <>{nodes([[1,4],[5,18],[9,7],[13,21],[18,11],[22,2]])}<path d="m1 4 17 7M5 18l8 3m-12 2L22 3" /></>;
  if (id.startsWith('elliott-')) return <>{nodes([[1,21],[8,14],[14,22],[22,14]])}<text x={6} y={10} stroke="none" fill="currentColor" fontSize={8}>{id === 'elliott-impulse' ? '1' : id === 'elliott-double' || id === 'elliott-triple' ? 'W' : 'A'}</text><text x={19} y={10} stroke="none" fill="currentColor" fontSize={8}>{id === 'elliott-impulse' ? '5' : id === 'elliott-triangle' ? 'E' : id === 'elliott-double' ? 'Y' : id === 'elliott-triple' ? 'Z' : 'C'}</text></>;
  if (id === 'cyclic-lines') return <><path d="M3 1v22m5-22v22m5-22v22m7-22v22" />{nodes([[3,13],[8,13]])}</>;
  if (id === 'time-cycles') return <>{nodes([[3,18],[12,18],[21,18]])}<path d="M1 8q11 0 11 10M12 18q0-10 11-10M3 18q0-10 9-10m0 0q9 0 9 10" /></>;
  if (id === 'sine-line') return <>{nodes([[5,5],[19,19]])}<path d="M1 20C7-25 17 48 23 3" /></>;
  if (id === 'long-position' || id === 'short-position') return <>{nodes([[3,3],[3,21]])}<path d="M5 3h18M5 21h18M9 15h14" /><text x={8} y={12} stroke="none" fill="currentColor" fontSize={9}>{id === 'long-position' ? 'L' : 'S'}</text></>;
  if (['forecast', 'bars-pattern', 'ghost-feed', 'anchored-vwap'].includes(id)) return <><path d="M6 6v16m7-20v20m7-17v17" /><rect x={4} y={11} width={4} height={8} /><rect x={11} y={6} width={4} height={9} /><rect x={18} y={10} width={4} height={8} />{id === 'forecast' && <path d="M21 1v5m-2-2 2 2 2-2" />}{(id === 'ghost-feed' || id === 'anchored-vwap') && <path d="M1 19 23 8" />}</>;
  if (id === 'fixed-volume-profile' || id === 'anchored-volume-profile') return <>{nodes([[2,22],[22,3]])}<path d={id === 'fixed-volume-profile' ? 'M2 1v21m0-18h5v4H2m0 0h9v4H2m0 0h5v4H2m20-13v19' : 'M22 1v21m0-17h-6v4h6m0 0H9v4h13m0 0h-6v4h6M3 12h6'} /></>;
  if (id === 'sector') return <>{nodes([[3,2],[3,22],[22,22]], true)}<path d="M3 2a20 20 0 0 1 19 20" /></>;
  if (['price-range', 'date-range', 'measure'].includes(id)) return <>{nodes([[2,22],[22,2]])}<path d={id === 'price-range' ? 'M2 2h20M2 22h20M12 3v18m-3-15 3-3 3 3m-6 12 3 3 3-3' : id === 'date-range' ? 'M2 2v20M22 2v20M3 12h18m-3-3 3 3-3 3' : 'M2 2h20v20H2V2Zm3 10h14m-3-3 3 3-3 3M12 5v14m-3-11 3-3 3 3'} /></>;
  if (id === 'brush') return <BrushToolIcon />;
  if (id === 'highlighter') return <><path d="m13 1-8 13 8 6 9-5M5 14l-3 6 6 3 5-3m0-19 9 8" /></>;
  if (id === 'arrow' || id === 'arrow-marker') return <>{nodes([[3,21],[20,3]])}<path d="m10 5 10-2-2 10m-15 8L20 3" fill={id === 'arrow' ? 'currentColor' : 'none'} /></>;
  if (id.startsWith('arrow-')) return <path d="M8 23V12H2L12 1l10 11h-6v11H8Z" transform={`rotate(${id === 'arrow-down' ? 180 : id === 'arrow-left' ? -90 : id === 'arrow-right' ? 90 : 0} 12 12)`} />;
  if (id === 'rectangle' || id === 'rotated-rectangle') return nodes(id === 'rectangle' ? [[3,3],[21,3],[21,21],[3,21]] : [[12,1],[23,12],[12,23],[1,12]], true);
  if (id === 'triangle') return nodes([[3,3],[21,21],[3,21]], true);
  if (id === 'circle' || id === 'ellipse') return <><ellipse cx={12} cy={12} rx={id === 'circle' ? 10 : 11} ry={id === 'circle' ? 10 : 7} />{nodes(id === 'circle' ? [[12,12],[22,12]] : [[1,12],[12,5],[23,12],[12,19]])}</>;
  if (id === 'polyline' || id === 'path') return <>{nodes(id === 'path' ? [[1,17],[8,9],[16,18],[23,8]] : [[2,21],[2,9],[11,3],[21,3],[21,21]], id === 'polyline')}<path d={id === 'path' ? 'M16 8h7v7' : ''} /></>;
  if (['arc', 'curve', 'double-curve'].includes(id)) return <>{nodes(id === 'double-curve' ? [[3,3],[9,2],[21,21],[14,23]] : [[3,21],[20,3],[20,21]])}<path d={id === 'arc' ? 'M3 21Q24 21 20 3' : id === 'curve' ? 'M3 21Q3 3 20 3' : 'M3 3C-8 6 34 17 21 21'} /></>;
  if (id === 'text') return <TextToolIcon />;
  if (id === 'note' || id === 'price-note') return <><path d="M3 2h18v14H3V2Zm9 14v5" /><circle cx={12} cy={22} r={1.5} /><text x={7} y={13} stroke="none" fill="currentColor" fontSize={12}>{id === 'note' ? 'T' : '$'}</text></>;
  if (id === 'pin') return <><path d="M3 10a9 9 0 0 1 18 0c0 6-9 13-9 13S3 16 3 10Z" /><circle cx={12} cy={9} r={4} /></>;
  if (id === 'table') return <path d="M1 2h22v20H1V2Zm0 6h22M1 15h22M7 2v20" />;
  if (['callout', 'comment', 'price-label'].includes(id)) return <path d={id === 'comment' ? 'M2 22V11a10 10 0 0 1 20 0v1a10 10 0 0 1-10 10H2Z' : 'M2 2h20v15H8l-6 6V2Z'} />;
  if (id === 'signpost') return <><circle cx={12} cy={10} r={9} /><path d="M12 19v5m0-21 2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1 2-5Z" /></>;
  if (id === 'flag-mark') return <path d="M3 23V2h19l-5 6 5 6H3" />;
  if (id === 'image') return <><rect x={1} y={1} width={22} height={22} rx={3} /><circle cx={7} cy={7} r={2} /><path d="m2 19 7-8 5 7 4-5 5 7" /></>;
  if (id === 'linked-post') return <path d="M2 2h5l15 20h-5L2 2Zm20 0L2 22" />;
  if (id === 'idea') return <IdeaIcon />;
  if (family === 'icons') return <SymbolToolIcon />;
  return <TrendToolIcon />;
}
export const DRAWING_TOOL_ICONS = Object.fromEntries((Object.keys(DRAWING_CATALOG) as DrawingType[]).map(id => [id, glyph(`Drawing-${id}`, <DrawingSymbol id={id} />)])) as Record<DrawingType, LucideIcon>;
