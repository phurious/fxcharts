import type { PublicationSummary } from '../lib/publications';

export const PUBLIC_LIST_TIMEOUT_MS = 4500;
export const PUBLIC_LIST_UNAVAILABLE = 'Community publications are temporarily unavailable. The original strategies remain available in the strategy library.';
export type PublicListSeed = { scripts: PublicationSummary[]; hasMore: boolean; unavailable: boolean };

// Failure is kept outside the persistent cache: an outage must never cache an
// empty community as if the query succeeded. Bound cache/backend stalls too.
export async function publicListSeed(load: () => Promise<{ scripts: PublicationSummary[]; hasMore: boolean }>, timeoutMs = PUBLIC_LIST_TIMEOUT_MS): Promise<PublicListSeed> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      Promise.resolve().then(load),
      new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('Public list timeout')), timeoutMs); }),
    ]);
    if (!result || !Array.isArray(result.scripts) || typeof result.hasMore !== 'boolean') throw new Error('Invalid public list');
    return { ...result, unavailable: false };
  } catch {
    return { scripts: [], hasMore: false, unavailable: true };
  } finally { clearTimeout(timeout); }
}
