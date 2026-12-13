export function ChartStyleIcon({ type, size = 22 }: { type: string; size?: number }) {
  const glyphs: Record<string, React.ReactNode> = {
    bars: <><path d="M7 3v18m-4-5h4m0-8h4M18 2v20m-4-9h4m0 5h4" /></>,
    candles: <><path d="M6 2v4m0 12v4M17 3v5m0 9v4" /><path d="M3 6h6v12H3zM14 8h6v9h-6z" /></>,
    'hollow-candles': <><path d="M6 2v20M17 3v18M3 6h6v12H3zM14 8h6v9h-6zM3 7l6 4M3 11l6 4M3 15l5 3" /></>,
    'volume-candles': <><path d="M5 3v18M16 1v22M2 8h6v9H2zM11 5h10v15H11z" /></>,
    line: <path d="m1 20 8-10 6 5 8-12" />,
    'line-markers': <><path d="m1 20 6-8m3-1 4 3m4-1 5-10" /><circle cx="8" cy="10" r="2.5" /><circle cx="16" cy="15" r="2.5" /></>,
    'step-line': <path d="M2 21h4V8h6v5h5V2h5" />,
    area: <><path d="m1 17 8-9 6 5 8-10M1 23l8-10 6 5 8-10M5 23l4-5m4 5 4-5m4 5 2-3" /></>,
    'hlc-area': <><path d="m1 10 6-5 6 6 10-9M1 16l6-5 6 6 10-9M1 22l6-5 6 6 10-9" /></>,
    baseline: <><path d="m2 20 5-8m1-4 3-5 4 6m3 4 4-6" /><path d="M1 12h22" strokeDasharray="1 2" /></>,
    columns: <path d="M2 12h4v10H2zM10 2h4v20h-4zM18 16h4v6h-4z" />,
    'high-low': <path d="M4 3h5v18H4zM15 7h5v14h-5z" />,
    'volume-footprint': <><path d="M5 2v20M2 6h6v12H2zM12 4h11m-11 5h11m-11 5h11m-11 5h11" /></>,
    ticks: <><path d="M2 19c3 0 4-3 6-6s4-6 7-8 5-3 7-3" /><circle cx="8" cy="12" r="1.8" /><circle cx="14" cy="7" r="1.8" /><circle cx="20" cy="4" r="1.8" /></>,
    tpo: <path d="M2 2h6v20H2zM8 8h6v14H8zM14 12h6v10h-6zM2 8h6m-6 6h18m-18 4h18" />,
    'session-volume-profile': <path d="M2 2h6v20H2zM8 7h11v5H8zM8 12h15v5H8zM8 17h9v5H8z" />,
    'heikin-ashi': <><path d="M6 2v20M17 2v20M3 7h6v12H3zM14 5h6v10h-6z" /></>,
    renko: <path d="M2 16h6v6H2zM8 10h6v6H8zM14 4h6v6h-6z" />,
    'line-break': <path d="M3 15h5v7H3zM8 9h5v13H8zM13 2h5v7h-5zM18 15h4v7h-4z" />,
    kagi: <path d="M2 22V7h6v11h6V2h7v13" />,
    'point-figure': <><path d="m3 3 5 5m0-5L3 8m0 4 5 5m0-5-5 5m12-6 4 4m0-4-4 4" /><circle cx="13" cy="8" r="2.5" /><circle cx="13" cy="19" r="2.5" /></>,
    range: <path d="M3 8h5v11H3zM10 2h5v11h-5zM17 7h5v11h-5z" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="miter" aria-hidden="true">{glyphs[type] ?? glyphs.candles}</svg>;
}
