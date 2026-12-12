import { absoluteUrl } from './site';

export type CrawlerRule = {
  userAgent: string | string[];
  allow: string[];
  disallow: string[];
  other: { 'Content-Signal': string };
};

const contentSignal = 'search=yes, ai-input=yes, ai-train=yes';
const publicAllow = ['/', '/api/strategy-examples/'];
const privateDisallow = ['/api/'];

export const crawlerRules: CrawlerRule[] = [
  { userAgent: '*', allow: publicAllow, disallow: privateDisallow, other: { 'Content-Signal': contentSignal } },
  {
    userAgent: ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'GPTBot', 'ClaudeBot'],
    allow: publicAllow,
    disallow: privateDisallow,
    other: { 'Content-Signal': contentSignal },
  },
];

export function robotsText() {
  const lines: string[] = [];
  for (const rule of crawlerRules) {
    for (const agent of Array.isArray(rule.userAgent) ? rule.userAgent : [rule.userAgent]) lines.push('User-Agent: ' + agent);
    for (const path of rule.allow) lines.push('Allow: ' + path);
    for (const path of rule.disallow) lines.push('Disallow: ' + path);
    lines.push('Content-Signal: ' + rule.other['Content-Signal'], '');
  }
  lines.push('Sitemap: ' + absoluteUrl('/sitemap.xml'));
  lines.push('Agentmap: ' + absoluteUrl('/.well-known/ard.json'), '');
  return lines.join('\n');
}
