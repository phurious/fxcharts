'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BellPlus, Check, ChevronDown, ChevronRight, ChevronUp, RotateCcw, Settings, ShoppingCart } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ChartContext, ChartTemplate } from '@/lib/chart-context';
import { contextualOrderType } from '@/lib/chart-context';
import { formatInstrumentPrice, instrument } from '@/lib/instruments';

export type ChartContextAction = 'reset' | 'copy-price' | 'paste' | 'alert' | 'sell' | 'buy' | 'order' | 'lock' | 'table' | 'objects' | 'save-template' | 'apply-template' | 'remove-indicators' | 'settings';
export function ChartContextMenu({ context, indicatorCount, indicatorsLocked, drawingsLocked, cursorLocked, templates, onAction, onClose }: {
  context: ChartContext; indicatorCount: number; indicatorsLocked: boolean; drawingsLocked: boolean; cursorLocked: boolean; templates: ChartTemplate[];
  onAction: (action: ChartContextAction, templateId?: string) => void; onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null), templateTrigger = useRef<HTMLButtonElement>(null), submenu = useRef<HTMLDivElement>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const close = useRef(onClose); close.current = onClose;
  const selectedInstrument = instrument(context.symbol);
  const symbol = selectedInstrument.deltaSymbol ?? (selectedInstrument.market ? selectedInstrument.market.base + selectedInstrument.market.quote : context.symbol);
  const price = context.price === null ? '—' : formatInstrumentPrice(context.symbol, context.price);
  const priceAvailable = context.price !== null;
  const [alt, setAlt] = useState('Alt+'), [command, setCommand] = useState('Ctrl+');
  useEffect(() => { if (/Mac|iPhone|iPad/.test(navigator.platform)) { setAlt('⌥'); setCommand('⌘'); } }, []);
  useLayoutEffect(() => {
    const element = root.current; if (!element) return;
    element.showPopover();
    const position = () => { element.style.maxHeight = Math.max(120, innerHeight - 16) + 'px'; const bounds = element.getBoundingClientRect(); element.style.left = Math.max(8, Math.min(context.x, innerWidth - bounds.width - 8)) + 'px'; element.style.top = Math.max(8, Math.min(context.y, innerHeight - bounds.height - 8)) + 'px'; };
    position(); element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    window.addEventListener('resize', position); return () => window.removeEventListener('resize', position);
  }, [context.x, context.y]);
  useLayoutEffect(() => {
    const element = submenu.current, trigger = templateTrigger.current; if (!templateOpen || !element || !trigger) return;
    const bounds = trigger.getBoundingClientRect(), width = element.getBoundingClientRect().width;
    element.style.left = Math.max(8, bounds.right + width + 8 < innerWidth ? bounds.right + 4 : bounds.left - width - 4) + 'px';
    element.style.maxHeight = Math.max(100, innerHeight - 16) + 'px';
    element.style.top = Math.max(8, Math.min(bounds.top, innerHeight - element.getBoundingClientRect().height - 8)) + 'px';
  }, [templateOpen]);
  useEffect(() => {
    const focused = Array.from(document.querySelectorAll<HTMLElement>('[data-chart-id]')).find(element => element.dataset.chartId === context.chartId);
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close.current(); };
    document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('pointerdown', outside); focused?.focus({ preventScroll: true }); };
  }, [context.chartId]);
  function navigate(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    const inSubmenu = !!submenu.current?.contains(event.target as Node);
    if (event.key === 'ArrowLeft' && inSubmenu) { event.preventDefault(); setTemplateOpen(false); templateTrigger.current?.focus(); return; }
    if (event.key === 'ArrowRight' && event.target === templateTrigger.current) { event.preventDefault(); setTemplateOpen(true); requestAnimationFrame(() => submenu.current?.querySelector<HTMLButtonElement>('button')?.focus()); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const area = inSubmenu ? submenu.current : root.current?.querySelector('.chart-context-scroll');
    const buttons = Array.from(area?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []), index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }
  function item(action: ChartContextAction, label: string, options: { icon?: LucideIcon; shortcut?: string; disabled?: boolean; checked?: boolean; reason?: string } = {}) {
    const Icon = options.checked ? Check : options.icon;
    return <button type="button" aria-label={label} role={action === 'lock' ? 'menuitemcheckbox' : 'menuitem'} aria-checked={action === 'lock' ? cursorLocked : undefined} disabled={options.disabled} title={options.reason ?? label} onClick={() => onAction(action)}><span className="chart-context-icon">{Icon && <Icon size={21} strokeWidth={1.5} aria-hidden="true" />}</span><span className="chart-context-label">{label}</span>{options.shortcut && <kbd>{options.shortcut}</kbd>}</button>;
  }
  return <div ref={root} popover="manual" role="menu" aria-label="Chart context menu" className="chart-context-menu" onKeyDown={navigate}>
    <div className="chart-context-scroll">
      {item('reset', 'Reset chart view', { icon: RotateCcw, shortcut: alt + 'R' })}<hr />
      {item('copy-price', 'Copy price ' + price, { disabled: !priceAvailable })}
      {item('paste', 'Paste', { shortcut: command + 'V', disabled: drawingsLocked, reason: drawingsLocked ? 'Unlock drawings to paste.' : undefined })}<hr />
      {item('alert', 'Add alert on ' + symbol + ' at ' + price + '…', { icon: BellPlus, shortcut: alt + 'A', disabled: !priceAvailable })}
      {item('sell', 'Sell 1 ' + symbol + ' @ ' + price + ' ' + contextualOrderType('sell', context.price ?? 0, context.lastPrice), { icon: ChevronDown, shortcut: alt + '⇧S', disabled: !priceAvailable })}
      {item('buy', 'Buy 1 ' + symbol + ' @ ' + price + ' ' + contextualOrderType('buy', context.price ?? 0, context.lastPrice), { icon: ChevronUp, shortcut: alt + '⇧B', disabled: !priceAvailable })}
      {item('order', 'Add order on ' + symbol + ' at ' + price + '…', { icon: ShoppingCart, shortcut: '⇧T', disabled: !priceAvailable })}<hr />
      {item('lock', cursorLocked ? 'Unlock vertical cursor line' : 'Lock vertical cursor line by time', { checked: cursorLocked, disabled: context.time === null })}<hr />
      {item('table', 'Table view')}{item('objects', 'Object tree')}
      <button ref={templateTrigger} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={templateOpen} onPointerEnter={() => setTemplateOpen(true)} onClick={() => setTemplateOpen(true)}><span className="chart-context-icon" /><span className="chart-context-label">Chart template</span><ChevronRight size={17} /></button><hr />
      {item('remove-indicators', indicatorCount ? 'Remove ' + indicatorCount + (indicatorCount === 1 ? ' indicator' : ' indicators') : 'Remove indicators', { disabled: !indicatorCount || indicatorsLocked, reason: indicatorsLocked ? 'Unlock indicators to remove them.' : undefined })}<hr />
      {item('settings', 'Settings…', { icon: Settings })}
    </div>
    {templateOpen && <div ref={submenu} role="menu" aria-label="Chart templates" className="chart-context-submenu"><button role="menuitem" onClick={() => onAction('save-template')}>Save chart template…</button>{templates.length > 0 && <hr />}{templates.map(template => <button role="menuitem" key={template.id} title={template.name} disabled={indicatorsLocked} onClick={() => onAction('apply-template', template.id)}>{template.name}</button>)}</div>}
  </div>;
}
