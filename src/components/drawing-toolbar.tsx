'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Cloud, CircleHelp, Eraser, MousePointer2, Square, Star, TrendingUp, ZoomIn, ZoomOut, Scan, Dot, WandSparkles, Presentation, Search, type LucideIcon } from 'lucide-react';
import type { CursorMode, DrawingStyle, DrawingType, Tool, Workspace } from '@/lib/types';
import { DRAWING_SPECS } from '@/lib/drawings';
import { FAMILY_NAMES, drawingMenuName, drawingSection, type DrawingFamily } from '@/lib/drawing-catalog';
import { IconButton } from './ui';
import { CrossCursorIcon, DotCursorIcon, DemonstrationCursorIcon, DRAWING_TOOL_ICONS, TrendToolIcon, FibonacciToolIcon, PatternToolIcon, PositionToolIcon, BrushToolIcon, TextToolIcon, SymbolToolIcon, RangeToolIcon, RulerToolIcon, MagnetToolIcon, StrongMagnetIcon, KeepDrawingIcon, LockedToolIcon, UnlockedToolIcon, HideToolIcon, DeleteToolIcon, LayersIcon } from './trading-icons';
import { EmojiPicker } from './emoji-picker';

type Menu = DrawingFamily | 'cursors' | 'ranges' | 'magnet' | 'zoom' | 'lock' | 'hide' | 'remove' | 'sync';
const FAMILY_ICONS: Record<DrawingFamily, LucideIcon> = { trends: TrendToolIcon, fibonacci: FibonacciToolIcon, patterns: PatternToolIcon, forecasting: PositionToolIcon, shapes: BrushToolIcon, annotations: TextToolIcon, icons: SymbolToolIcon };
const PRIMARY: Record<DrawingFamily, DrawingType> = { trends: 'trend', fibonacci: 'fib', patterns: 'xabcd', forecasting: 'long-position', shapes: 'brush', annotations: 'text', icons: 'icon' };
const cursors: { id: CursorMode; name: string; icon: LucideIcon }[] = [{ id: 'cross', name: 'Cross', icon: CrossCursorIcon }, { id: 'dot', name: 'Dot', icon: DotCursorIcon }, { id: 'arrow', name: 'Arrow cursor', icon: MousePointer2 }, { id: 'demonstration', name: 'Demonstration', icon: DemonstrationCursorIcon }, { id: 'magic', name: 'Magic', icon: WandSparkles }, { id: 'eraser', name: 'Eraser', icon: Eraser }];
const primaryLabels: Partial<Record<DrawingType, string>> = { trend: 'Trend line · two clicks', fib: 'Fibonacci retracement · two clicks', 'long-position': 'Long position · three clicks', brush: 'Brush · drag to draw', text: 'Text annotation · one click', icon: 'Icon annotation · one click', xabcd: 'XABCD pattern · five clicks' };

export function DrawingToolbar({ tool, onTool, workspace, patch, remove, manage, zoom, resetView, onSync, onHelp, currentChartId }: {
  tool: Tool; onTool: (tool: Tool) => void; workspace: Workspace; patch: (value: Partial<Workspace>) => void;
  remove: (target?: 'drawings' | 'indicators' | 'both') => void; manage: () => void; zoom: (factor: number) => void; resetView: () => void;
  onSync: (enabled: boolean) => void;
  onHelp: (id: DrawingType) => void; currentChartId: string;
}) {
  const [open, setOpen] = useState<Menu | null>(null), [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [lastTools, setLastTools] = useState(PRIMARY);
  const menu = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement | null>(null);
  const [position, setPosition] = useState({ left: 54, top: 70 });
  const magnetMode = workspace.drawingMagnetMode ?? (workspace.drawingMagnet ? 'strong' : 'off');
  useEffect(() => {
    if (!open) return;
    const rect = menu.current?.getBoundingClientRect(), rail = menu.current?.closest('nav')?.getBoundingClientRect();
    const flyout = menu.current?.querySelector<HTMLElement>('.drawing-flyout'), height = Math.min(flyout?.scrollHeight ?? 390, window.innerHeight - 16);
    if (rect && rail) setPosition({ left: rail.right, top: Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)) });
    const outside = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(null); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(null); trigger.current?.focus(); e.preventDefault(); e.stopPropagation(); }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? []).filter(item => !item.disabled), index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : index < 0 ? e.key === 'ArrowDown' ? 0 : items.length - 1 : (index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
        items[next]?.focus(); e.preventDefault();
      }
    };
    menu.current?.querySelector<HTMLInputElement>('input')?.focus();
    if (!menu.current?.querySelector('input')) menu.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  }, [open]);
  function select(id: Tool, glyph?: DrawingStyle['icon']) {
    if (glyph) patch({ drawingDefaults: { ...workspace.drawingDefaults, icon: glyph } });
    if (id !== 'cursor' && id !== 'ruler' && id !== 'zoom-select') setLastTools(previous => ({ ...previous, [DRAWING_SPECS[id].family]: id }));
    onTool(id); setOpen(null);
  }
  function row(id: Menu, label: string, icon: LucideIcon, primaryLabel: string, active: boolean, primary: () => void, content: React.ReactNode, heading = label, disabled = false) {
    return <div className="drawing-tool-group" ref={open === id ? menu : undefined}>
      <IconButton icon={icon} label={primaryLabel} active={active} disabled={disabled} onClick={primary} />
      <button className="drawing-group-chevron" aria-label={label} aria-haspopup="menu" aria-expanded={open === id} onClick={e => { trigger.current = e.currentTarget; setQuery(''); setSearchOpen(false); setOpen(open === id ? null : id); }}><ChevronRight size={10} /></button>
      {open === id && <div className={`drawing-flyout catalog-flyout menu-${id}`} style={{ ...position, maxHeight: `calc(100dvh - ${position.top + 10}px)` }} role="menu" aria-label={label}>{heading && <strong>{heading}</strong>}{content}</div>}
    </div>;
  }
  function family(family: DrawingFamily) {
    const primary = lastTools[family], icon = primary === PRIMARY[family] ? FAMILY_ICONS[family] : DRAWING_TOOL_ICONS[primary], choices = (Object.keys(DRAWING_SPECS) as DrawingType[]).filter(id => DRAWING_SPECS[id].family === family && DRAWING_SPECS[id].name.toLowerCase().includes(query.toLowerCase()));
    const content = family === 'icons' ? <EmojiPicker onEmoji={emoji => { patch({ drawingDefaults: { ...workspace.drawingDefaults, emoji } }); select('emoji'); }} onIcon={glyph => select('icon', glyph)} /> : <>
      <button className="catalog-search-toggle" aria-label={`Search ${FAMILY_NAMES[family]}`} onClick={() => setSearchOpen(value => !value)}><Search size={16} /></button>
      {searchOpen && <label className="drawing-catalog-search"><input autoFocus aria-label={`Search ${FAMILY_NAMES[family]}`} placeholder="Search tools…" value={query} onChange={e => setQuery(e.target.value)} /></label>}
      {choices.map((id, i) => { const Icon = DRAWING_TOOL_ICONS[id], favorite = workspace.favoriteDrawingTools?.includes(id); return <div key={id} className="catalog-tool-row">{i > 0 && drawingSection(id) !== drawingSection(choices[i - 1]) && <strong className="catalog-section-label">{drawingSection(id)}</strong>}<div className="catalog-tool-choice"><button role="menuitem" aria-label={DRAWING_SPECS[id].name} aria-current={tool === id ? 'true' : undefined} data-tool-id={id} title={DRAWING_SPECS[id].hint} onClick={() => select(id)}><Icon size={24} strokeWidth={1.3} /><span>{drawingMenuName(id)}</span></button><div className="catalog-tool-actions"><button aria-label={`About ${DRAWING_SPECS[id].name}`} onClick={() => { onHelp(id); setOpen(null); }}><CircleHelp size={17} /></button><button aria-label={`${favorite ? 'Remove' : 'Add'} ${DRAWING_SPECS[id].name} ${favorite ? 'from' : 'to'} favorites`} aria-pressed={!!favorite} disabled={!favorite && (workspace.favoriteDrawingTools?.length ?? 0) >= 24} onClick={() => patch({ favoriteDrawingTools: favorite ? workspace.favoriteDrawingTools!.filter(value => value !== id) : [...(workspace.favoriteDrawingTools ?? []), id] })}><Star size={18} fill={favorite ? 'currentColor' : 'none'} /></button></div></div></div>; })}
      {!choices.length && <p className="drawing-no-results">No tools match this search.</p>}
    </>;
    return row(family, FAMILY_NAMES[family], icon, primaryLabels[primary] ?? DRAWING_SPECS[primary].name, tool !== 'cursor' && tool !== 'ruler' && tool !== 'zoom-select' && DRAWING_SPECS[tool].family === family, () => { if (family === 'icons') { setOpen(open === family ? null : family); setSearchOpen(false); } else select(primary); }, content, family === 'icons' ? '' : choices[0] ? drawingSection(choices[0]) : FAMILY_NAMES[family]);
  }
  function hide(key: 'drawingsHidden' | 'indicatorsHidden' | 'positionsHidden') { patch({ [key]: !workspace[key] }); setOpen(null); }
  const hideAll = !!workspace.drawingsHidden && !!workspace.indicatorsHidden && !!workspace.positionsHidden;
  const drawingCount = workspace.drawings.filter(d => d.symbol === workspace.symbol && (!d.chartId || d.chartId === currentChartId && (d.layoutId ?? 'unnamed') === (workspace.selectedLayoutId ?? 'unnamed'))).length;
  const indicatorCount = workspace.indicators.length + (workspace.showVolume ? 1 : 0);
  function toggle(key: 'removeLockedDrawings' | 'valuesOnLongPress' | 'snapToIndicators', label: string, value: boolean, disabled = false) { return <label className={`catalog-toggle ${disabled ? 'disabled-toggle' : ''}`}><span>{label}</span><input type="checkbox" role="switch" aria-label={label} checked={value} disabled={disabled} onChange={e => patch({ [key]: e.target.checked })} /></label>; }
  return <nav className="drawing-toolbar" aria-label="Drawing tools">
    {row('cursors', 'Cursor options', cursors.find(c => c.id === (workspace.cursorMode ?? 'cross'))!.icon, 'Crosshair / select', tool === 'cursor', () => { patch({ cursorMode: 'cross' }); select('cursor'); }, <>{cursors.map(choice => <button key={choice.id} role="menuitem" aria-current={(workspace.cursorMode ?? 'cross') === choice.id ? 'true' : undefined} className={choice.id === 'eraser' ? 'catalog-separated' : ''} onClick={() => { patch({ cursorMode: choice.id }); select('cursor'); }}><choice.icon size={24} /><span>{choice.name === 'Arrow cursor' ? 'Arrow' : choice.name}</span></button>)}{toggle('valuesOnLongPress', 'Values tooltip on long press', workspace.valuesOnLongPress !== false)}</>, '')}
    {family('trends')}{family('fibonacci')}{family('patterns')}{family('forecasting')}{family('shapes')}{family('annotations')}{family('icons')}
    <span className="rail-divider drawing-divider-first" />
    {row('ranges', 'Range tools', RangeToolIcon, 'Price and time measurement', ['measure', 'price-range', 'date-range'].includes(tool), () => select('measure'), (['measure', 'price-range', 'date-range'] as const).map(id => <button key={id} role="menuitem" onClick={() => select(id)}><RangeToolIcon size={18} /><span>{DRAWING_SPECS[id].name}</span></button>))}
    <IconButton icon={RulerToolIcon} label="Ruler · temporary measurement" active={tool === 'ruler'} onClick={() => select('ruler')} />
    {row('zoom', 'Zoom selection options', ZoomIn, 'Zoom selection', tool === 'zoom-select', () => select('zoom-select'), <><button role="menuitem" onClick={() => { zoom(1.3); setOpen(null); }}><ZoomIn size={18} />Zoom in</button><button role="menuitem" onClick={() => { zoom(1 / 1.3); setOpen(null); }}><ZoomOut size={18} />Zoom out</button><button role="menuitem" onClick={() => { resetView(); setOpen(null); }}><Scan size={18} />Reset view</button></>)}
    <span className="rail-divider drawing-divider-second" />
    {row('magnet', 'Snap drawings to candle prices options', magnetMode === 'strong' ? StrongMagnetIcon : MagnetToolIcon, 'Snap drawings to candle prices', magnetMode !== 'off', () => patch({ drawingMagnet: magnetMode === 'off', drawingMagnetMode: magnetMode === 'off' ? 'strong' : 'off' }), <>{(['weak', 'strong', 'off'] as const).map(mode => { const Icon = mode === 'strong' ? StrongMagnetIcon : MagnetToolIcon; return <button key={mode} role="menuitem" aria-label={mode === 'weak' ? 'Weak magnet (near prices)' : mode === 'strong' ? 'Strong magnet' : 'Off'} aria-current={magnetMode === mode ? 'true' : undefined} onClick={() => { patch({ drawingMagnetMode: mode, drawingMagnet: mode !== 'off' }); setOpen(null); }}><Icon size={24} /><span>{mode === 'off' ? 'Off' : mode === 'weak' ? 'Weak magnet' : 'Strong magnet'}</span></button>; })}{toggle('snapToIndicators', 'Snap to indicators', !!workspace.snapToIndicators, !workspace.indicators.some(id => ['SMA', 'EMA', 'BB'].includes(id)))}</>, '')}
    <IconButton icon={KeepDrawingIcon} label="Stay in drawing mode" active={!!workspace.stayInDrawingMode} onClick={() => patch({ stayInDrawingMode: !workspace.stayInDrawingMode })} />
    {row('lock', 'Lock options', workspace.drawingsLocked ? LockedToolIcon : UnlockedToolIcon, 'Lock drawings', !!workspace.drawingsLocked, () => patch({ drawingsLocked: !workspace.drawingsLocked }), <><button role="menuitem" aria-current={workspace.drawingsLocked ? 'true' : undefined} onClick={() => { patch({ drawingsLocked: !workspace.drawingsLocked }); setOpen(null); }}>Lock drawings</button><button role="menuitem" aria-current={workspace.indicatorsLocked ? 'true' : undefined} onClick={() => { patch({ indicatorsLocked: !workspace.indicatorsLocked }); setOpen(null); }}>Lock indicators</button><button role="menuitem" aria-current={workspace.indicatorsLocked && workspace.drawingsLocked ? 'true' : undefined} onClick={() => { const locked = !(workspace.drawingsLocked && workspace.indicatorsLocked); patch({ drawingsLocked: locked, indicatorsLocked: locked }); setOpen(null); }}>Lock all</button></>, '')}
    {row('hide', 'Hide options', HideToolIcon, 'Hide drawings', !!workspace.drawingsHidden, () => hide('drawingsHidden'), <>{(['drawingsHidden', 'indicatorsHidden', 'positionsHidden'] as const).map((key, i) => <button key={key} role="menuitem" aria-label={['Hide drawings', 'Hide indicators', 'Hide positions'][i]} onClick={() => hide(key)}><span>{['Hide drawings', 'Hide indicators', 'Hide positions and orders'][i]}</span>{workspace[key] && <Check size={14} />}</button>)}<button role="menuitem" onClick={() => { patch({ drawingsHidden: !hideAll, indicatorsHidden: !hideAll, positionsHidden: !hideAll }); setOpen(null); }}><span>Hide all</span>{hideAll && <Check size={14} />}</button></>, '')}
    <span className="rail-divider drawing-divider-last" />
    {row('remove', 'Remove options', DeleteToolIcon, 'Remove drawings for this symbol', false, () => remove('drawings'), <>{(['drawings', 'indicators', 'both'] as const).map((target, i) => <button key={target} role="menuitem" aria-label={['Remove drawings', 'Remove indicators', 'Remove drawings and indicators'][i]} aria-description={`${drawingCount} drawings, ${indicatorCount} indicators`} disabled={target !== 'indicators' && !!workspace.drawingsLocked && !workspace.removeLockedDrawings || target !== 'drawings' && !!workspace.indicatorsLocked} onClick={() => { remove(target); setOpen(null); }}><span>{[`Remove ${drawingCount} drawings`, `Remove ${indicatorCount} indicators`, `Remove ${drawingCount} drawings & ${indicatorCount} indicators`][i]}</span></button>)}{toggle('removeLockedDrawings', 'Always remove locked drawings', !!workspace.removeLockedDrawings)}</>, '', !workspace.removeLockedDrawings && (!!workspace.drawingsLocked || !workspace.drawings.some(d => d.symbol === workspace.symbol && !d.locked)))}
    <div className="rail-spacer" />
    {row('sync', 'Sync drawings options', LayersIcon, 'Synchronize drawings across charts', workspace.drawingSync !== 'chart', () => { onSync(workspace.drawingSync === 'chart'); setOpen(null); }, <><button role="menuitem" onClick={() => { onSync(true); setOpen(null); }}><LayersIcon size={18} /><span>Sync across charts and layouts</span>{workspace.drawingSync !== 'chart' && <Check size={14} />}</button><button role="menuitem" onClick={() => { onSync(false); setOpen(null); }}><Square size={18} /><span>Current chart only</span>{workspace.drawingSync === 'chart' && <Check size={14} />}</button></>)}
    <IconButton icon={Cloud} label="Manage and save drawings" onClick={manage} />
  </nav>;
}
