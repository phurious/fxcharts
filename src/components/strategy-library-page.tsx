'use client';
import { useState } from 'react';
import { Search } from 'lucide-react';
import { NonChartFooter, NonChartHeader } from './non-chart-shell';
import { StrategyExampleRows } from './strategy-example-rows';

export function StrategyLibraryPage() {
  const [query, setQuery] = useState('');
  return <div className="scripts-page"><NonChartHeader active="scripts" /><main className="strategy-library">
    <a className="script-back" href="/scripts">Community scripts</a>
    <h1>Open-source strategies</h1><p className="strategy-library-intro">Five original MIT strategies with public code, entry and exit rules, failure conditions and a reproducible BTC/USDT test setup. Inspect a strategy, then add an editable copy to your chart.</p>
    <label className="script-search strategy-library-search"><Search size={18} /><input aria-label="Search strategies" placeholder="Search strategies" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <StrategyExampleRows query={query} />
    <p className="strategy-library-note">These examples use long positions. Strategy Tester simulates fills with your chosen capital, fees and slippage; results depend on the market, timeframe and loaded history.</p>
  </main><NonChartFooter /></div>;
}
