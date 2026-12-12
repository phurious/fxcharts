import { CircleHelp } from 'lucide-react';
import { CONTACT_URL } from '@/lib/site';

export function ChartSiteInfo({ onDataAttribution }: { onDataAttribution: () => void }) {
  return <details className="chart-site-info">
    <summary aria-label="Help and site information" title="Help and site information"><CircleHelp size={22}/></summary>
    <div className="chart-site-info-menu">
      <strong>FirstChartView</strong>
      <button onClick={onDataAttribution}>Chart help and data attribution</button>
      <nav aria-label="Site information">
        <a href="/features">Community features</a>
        <a href="/crypto-charting-software">Crypto charting features</a>
        <a href="/guides">Chart and strategy guides</a>
        <a href="/about">About</a><a href="/contact">Contact</a>
        <a href="/terms">Terms</a><a href="/privacy">Privacy</a>
        <a href="/docs">Documentation</a><a href="/docs/public-api">API and MCP access</a>
        <a href="/llms.txt">AI documentation</a>
        <a href="/.well-known/mcp/server-card.json">MCP Server Card</a>
        <a href={CONTACT_URL} target="_blank" rel="noreferrer">Feedback on X</a>
      </nav>
    </div>
  </details>;
}
