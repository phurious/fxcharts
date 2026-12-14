'use client';
import type { LucideIcon } from 'lucide-react';
import { Bitcoin, Landmark } from 'lucide-react';
import { instrument } from '@/lib/instruments';

function CurrencyFlagSvg({ code }: { code: string }) {
  switch (code) {
    case 'EUR':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#003399" />
          <circle cx="12" cy="12" r="7.2" fill="none" stroke="#ffcc00" strokeWidth="1.9" strokeDasharray="1.5 2.27" />
        </svg>
      );
    case 'USD':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#ffffff" />
          <path d="M0 0h24v3.4H0zm0 6.8h24v3.4H0zm0 6.8h24V17H0zm0 6.8h24V24H0z" fill="#b22234" />
          <rect width="11.5" height="13.6" fill="#3c3b6e" />
          <circle cx="3.5" cy="4" r="1" fill="#fff" />
          <circle cx="7.8" cy="4" r="1" fill="#fff" />
          <circle cx="5.6" cy="7" r="1" fill="#fff" />
          <circle cx="3.5" cy="10" r="1" fill="#fff" />
          <circle cx="7.8" cy="10" r="1" fill="#fff" />
        </svg>
      );
    case 'GBP':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#012169" />
          <path d="M0 0l24 24M24 0L0 24" stroke="#ffffff" strokeWidth="4.2" />
          <path d="M0 0l24 24M24 0L0 24" stroke="#c8102e" strokeWidth="2.1" />
          <path d="M12 0v24M0 12h24" stroke="#ffffff" strokeWidth="6.4" />
          <path d="M12 0v24M0 12h24" stroke="#c8102e" strokeWidth="3.8" />
        </svg>
      );
    case 'JPY':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="11.5" fill="#ffffff" stroke="#d0d7de" strokeWidth="1" />
          <circle cx="12" cy="12" r="5.5" fill="#bc002d" />
        </svg>
      );
    case 'CHF':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#d52b1e" />
          <path d="M10 5.5h4v4.5h4.5v4H14v4.5h-4V14H5.5v-4H10z" fill="#ffffff" />
        </svg>
      );
    case 'CAD':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#ffffff" />
          <rect width="6" height="24" fill="#d80621" />
          <rect x="18" width="6" height="24" fill="#d80621" />
          <path d="M12 6l1.6 3.5 2.9-.7-1.4 3.2 2.1 1.5-3.8.5v3.5h-2.8V14l-3.8-.5 2.1-1.5-1.4-3.2 2.9.7z" fill="#d80621" />
        </svg>
      );
    case 'AUD':
    case 'NZD':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#00247d" />
          <circle cx="16.5" cy="7.5" r="1.4" fill={code === 'NZD' ? '#cc142b' : '#ffffff'} />
          <circle cx="18.5" cy="12" r="1.3" fill={code === 'NZD' ? '#cc142b' : '#ffffff'} />
          <circle cx="15.5" cy="16.5" r="1.5" fill={code === 'NZD' ? '#cc142b' : '#ffffff'} />
          <circle cx="7.5" cy="14.5" r="1.7" fill="#ffffff" />
          <path d="M0 6h11M5.5 0v12" stroke="#ffffff" strokeWidth="2.4" />
          <path d="M0 6h11M5.5 0v12" stroke="#cc142b" strokeWidth="1.3" />
        </svg>
      );
    case 'XAU':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#c79b27" />
          <path d="M8.5 7h7l2.5 4.5H6zM5 13h6l2 4.5H3zM13 13h6l2 4.5h-8z" fill="#fff6d6" />
        </svg>
      );
    case 'XAG':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" fill="#7c8796" />
          <path d="M8.5 7h7l2.5 4.5H6zM5 13h6l2 4.5H3zM13 13h6l2 4.5h-8z" fill="#f1f5f9" />
        </svg>
      );
    default:
      return null;
  }
}

const FOREX_FLAG_CODES = new Set(['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'XAU', 'XAG']);

export function InstrumentIcon({ symbol, tiny = false }: { symbol: string; tiny?: boolean }) {
  const item = instrument(symbol);
  const market = item.market;
  if (market && (market.provider === 'oanda' || market.provider === 'backtest') && FOREX_FLAG_CODES.has(market.base) && FOREX_FLAG_CODES.has(market.quote)) {
    return (
      <span className={`forex-pair-icon ${tiny ? 'tiny' : ''}`} aria-hidden="true">
        <span className="forex-flag-quote"><CurrencyFlagSvg code={market.quote} /></span>
        <span className="forex-flag-base"><CurrencyFlagSvg code={market.base} /></span>
      </span>
    );
  }
  return (
    <span className={`coin-icon ${tiny ? 'tiny' : ''}`} style={{ background: item.color }} aria-hidden="true">
      {symbol === 'XAUUSD' ? (
        <svg width="18" height="15" viewBox="0 0 24 20" fill="white"><path d="M9 1h6l3 6H6zM3 10h7l3 7H0zM14 10h7l3 7H11z" /></svg>
      ) : item.short === 'BTC' ? (
        <Bitcoin size={tiny ? 13 : 22} />
      ) : item.badge === 'bank' ? (
        <Landmark size={tiny ? 13 : 20} />
      ) : (
        <span className={item.badge === '50' || item.badge === '500' ? 'badge-numeral' : ''}>{item.badge ?? item.short[0]}</span>
      )}
    </span>
  );
}

export function IconButton({ icon: Icon, label, title, active = false, disabled, onClick, className = '' }: { icon: LucideIcon; label: string; title?: string; active?: boolean; disabled?: boolean; onClick?: () => void; className?: string }) {
  return <button className={`icon-button ${active ? 'active' : ''} ${className}`} title={title ?? label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}><Icon size={19} strokeWidth={1.7} /></button>;
}

export function Sparkline({ values, positive }: { values: number[]; positive: boolean }) {
  const min = Math.min(...values), max = Math.max(...values);
  const points = values.map((v, i) => `${i / Math.max(1, values.length - 1) * 72},${24 - (v - min) / (max - min || 1) * 20}`).join(' ');
  return <svg width="72" height="28" viewBox="0 0 72 28" aria-hidden="true"><polyline points={points} fill="none" stroke={positive ? '#089981' : '#f23645'} strokeWidth="1.5" /></svg>;
}
