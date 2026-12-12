'use client';
import type { LucideIcon } from 'lucide-react';
import { Bitcoin, Landmark } from 'lucide-react';
import { instrument } from '@/lib/instruments';
export function InstrumentIcon({ symbol, tiny = false }: { symbol: string; tiny?: boolean }) {
  const item = instrument(symbol);
  return <span className={`coin-icon ${tiny ? 'tiny' : ''}`} style={{ background: item.color }} aria-hidden="true">{symbol === 'XAUUSD' ? <svg width="18" height="15" viewBox="0 0 24 20" fill="white"><path d="M9 1h6l3 6H6zM3 10h7l3 7H0zM14 10h7l3 7H11z" /></svg> : item.short === 'BTC' ? <Bitcoin size={tiny ? 13 : 22} /> : item.badge === 'bank' ? <Landmark size={tiny ? 13 : 20} /> : <span className={item.badge === '50' || item.badge === '500' ? 'badge-numeral' : ''}>{item.badge ?? item.short[0]}</span>}</span>;
}
export function IconButton({ icon: Icon, label, title, active = false, disabled, onClick, className = '' }: { icon: LucideIcon; label: string; title?: string; active?: boolean; disabled?: boolean; onClick?: () => void; className?: string }) {
  return <button className={`icon-button ${active ? 'active' : ''} ${className}`} title={title ?? label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}><Icon size={19} strokeWidth={1.7} /></button>;
}
export function Sparkline({ values, positive }: { values: number[]; positive: boolean }) {
  const min = Math.min(...values), max = Math.max(...values);
  const points = values.map((v, i) => `${i / Math.max(1, values.length - 1) * 72},${24 - (v - min) / (max - min || 1) * 20}`).join(' ');
  return <svg width="72" height="28" viewBox="0 0 72 28" aria-hidden="true"><polyline points={points} fill="none" stroke={positive ? '#089981' : '#f23645'} strokeWidth="1.5" /></svg>;
}
