import type { HistoryPage } from './history';

type Options = {
  cursor: () => number | undefined;
  fetch: (before: number) => Promise<HistoryPage>;
  publish: (page: HistoryPage) => void;
  loading: (loading: boolean) => void;
  error: (message: string | null) => void;
};

export const HISTORY_PAGE_SIZE = 500;
const PREFETCH_PAGES = 2, REFILL_PAGES = 3;

/** Two prepared pages per market hook, with bounded three-page refills. */
export function createHistoryPager(options: Options) {
  const prepared = new Map<number, HistoryPage>();
  let pending: { cursor: number; task: Promise<HistoryPage | null> } | null = null;
  let consuming: { cursor: number; task: Promise<HistoryPage | null> } | null = null;
  let warming: Promise<HistoryPage | null> | null = null, refilling: Promise<HistoryPage | null> | null = null;
  let nextCursor: number | undefined, stopped = false, disposed = false, emptyPages = 0, retryAfter = 0;
  const cursor = (before?: number) => before ?? nextCursor ?? options.cursor();

  function read(before: number): Promise<HistoryPage | null> {
    if (disposed) return Promise.resolve(null);
    if (prepared.has(before)) return Promise.resolve(prepared.get(before)!);
    if (pending) return pending.cursor === before ? pending.task : pending.task.then(() => read(before));
    const task = options.fetch(before).then(page => {
      if (disposed) return null;
      if (prepared.size >= PREFETCH_PAGES) prepared.delete(prepared.keys().next().value!);
      prepared.set(before, page);
      return page;
    }).catch(cause => {
      if (!disposed) {
        retryAfter = Date.now() + 5000;
        options.error(cause instanceof Error ? cause.message : 'Could not load older history.');
      }
      return null;
    }).finally(() => { if (pending?.task === task) pending = null; });
    pending = { cursor: before, task };
    return task;
  }

  function prefetch(): Promise<HistoryPage | null> {
    const before = cursor();
    if (disposed || stopped || before === undefined || before <= 0 || Date.now() < retryAfter) return Promise.resolve(null);
    if (warming) return warming;
    const task = (async () => {
      let at = before, last: HistoryPage | null = null;
      for (let i = 0; i < PREFETCH_PAGES && !disposed && !stopped; i++) {
        last = await read(at);
        if (!last || last.limitReason || !Number.isFinite(last.nextBefore) || last.nextBefore <= 0 || last.nextBefore >= at) break;
        at = last.nextBefore;
      }
      return last;
    })().finally(() => { if (warming === task) warming = null; });
    warming = task;
    return task;
  }

  function load(before?: number, replenish = false): Promise<HistoryPage | null> {
    const at = cursor(before);
    if (disposed || stopped || at === undefined || at <= 0 || replenish && Date.now() < retryAfter) return Promise.resolve(null);
    if (consuming) return consuming.cursor === at ? consuming.task : consuming.task.then(() => load(before, replenish));
    options.loading(true); options.error(null);
    const task = read(at).then(page => {
      if (!page || disposed) return null;
      prepared.delete(at);
      const advances = Number.isFinite(page.nextBefore) && page.nextBefore >= 0 && page.nextBefore < at;
      emptyPages = page.candles.length ? 0 : emptyPages + 1;
      if (advances) nextCursor = page.nextBefore;
      stopped = !!page.limitReason || !advances || emptyPages >= 3 || page.nextBefore === 0;
      options.publish(page);
      if (page.limitReason) options.error(page.limitReason);
      else if (!advances) options.error('Provider history did not advance.');
      else if (emptyPages >= 3) options.error('No candles returned in three older windows. The exchange may have gaps or limited history.');
      return page;
    }).finally(() => {
      if (consuming?.task === task) consuming = null;
      if (!disposed) {
        options.loading(false);
        if (replenish) void prefetch();
      }
    });
    consuming = { cursor: at, task };
    return task;
  }

  function refill(): Promise<HistoryPage | null> {
    if (disposed || stopped || Date.now() < retryAfter) return Promise.resolve(null);
    if (refilling) return refilling;
    const task = (async () => {
      let last: HistoryPage | null = null;
      for (let i = 0; i < REFILL_PAGES && !disposed && !stopped; i++) {
        const page = await load();
        if (!page) break;
        last = page;
      }
      return last;
    })().finally(() => {
      if (refilling === task) refilling = null;
      if (!disposed) void prefetch();
    });
    refilling = task;
    return task;
  }

  return { prefetch, load, refill, dispose: () => { disposed = true; prepared.clear(); } };
}

/** Three pages remaining: page 7 of 10 starts loading pages 11–13. */
export function historyBuffer(range: { from: number; to: number }) {
  return Math.max(HISTORY_PAGE_SIZE * REFILL_PAGES, Math.ceil((range.to - range.from) * 2));
}
