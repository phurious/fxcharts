export class HttpError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export function errorResponse(error: unknown, status = 400) {
  return Response.json({ error: error instanceof Error ? error.message : 'Request failed' }, { status: error instanceof HttpError ? error.status : status, headers: { 'Cache-Control': 'no-store', ...(error instanceof HttpError && error.status === 429 ? { 'Retry-After': '900' } : {}) } });
}
export function requestOrigin(request: Request) {
  // Next can normalize request.url to an internal hostname/port. Reconstruct
  // the authority: assigning URL.host alone retains an old port when the
  // public Host header has no port, breaking authentication behind a proxy.
  const internal = new URL(request.url);
  const configured = process.env.FIRSTCHARTVIEW_ORIGIN;
  const canonical = configured ? new URL(configured) : null;
  let expected: URL;
  try {
    expected = new URL((canonical?.protocol ?? internal.protocol) + '//' + (request.headers.get('host') ?? internal.host));
    if(expected.username||expected.password||expected.pathname!=='/'||expected.search||expected.hash)throw new Error('Invalid authority');
  } catch { throw new HttpError('Untrusted host',403); }
  if (canonical) {
    if (canonical.host !== expected.host) throw new HttpError('Untrusted host', 403);
    return canonical.origin;
  }
  if (!isLocalOrLanHostname(expected.hostname)) throw new HttpError('Only local workspace requests are allowed', 403);
  return expected.origin;
}
export function isLocalOrLanHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '[::1]' || lower === '::1' || lower.endsWith('.local') || lower.endsWith('.lan')) return true;
  // Single-label LAN hostnames (e.g. fxskynet) contain no public TLD dot.
  if (/^[a-z0-9][a-z0-9-]{0,62}$/i.test(lower)) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4) return false;
  const octets = ipv4.slice(1).map(Number);
  if (octets.some(n => n > 255)) return false;
  const [a, b] = octets;
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}
export function requireSameOrigin(request: Request) {
  const expected = requestOrigin(request);
  const origin = request.headers.get('origin');
  if (origin && origin !== expected) throw new HttpError('Cross-origin changes are not allowed', 403);
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError('Cross-site changes are not allowed', 403);
}
export function requireJson(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new HttpError('Expected application/json', 415);
}
export async function limitedJson(request: Request, maxBytes = 250000) {
  if (Number(request.headers.get('content-length')) > maxBytes) throw new HttpError('Request too large', 413);
  if (!request.body) throw new HttpError('Missing request body', 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new HttpError('Request too large', 413); }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally { reader.releaseLock(); }
}
