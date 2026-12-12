import { supportsLiveData } from '@/lib/instruments';
import { isInterval, intervalMinutes, intervalStart } from '@/lib/timeframes';
import { browserDataHeaders, DATA_CACHE_SECONDS } from '@/lib/data-cache';
import type { Interval } from '@/lib/types';
import { getHistoryPage } from '@/server/history';
import { historyInfo, setHistoryTracking } from '@/server/history-repository';
import { errorResponse } from '@/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
function validate(symbol: string, interval: string) { if (!supportsLiveData(symbol) || !isInterval(interval)) throw new Error('Choose a live crypto market and a supported timeframe.'); }
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams, symbol = params.get('symbol') ?? '', interval = params.get('interval') ?? '60';
    validate(symbol, interval);
    if (params.get('info') === '1') return Response.json({ info: await historyInfo(symbol, interval as Interval) }, { headers: browserDataHeaders(DATA_CACHE_SECONDS.historyInfo) });
    const before = Number(params.get('before'));
    if (!Number.isSafeInteger(before) || before <= intervalMinutes(interval) * 60 || before > Date.now() / 1000 + intervalMinutes(interval) * 60) throw new Error('Invalid historical cursor.');
    const page = await getHistoryPage(symbol, interval as Interval, before);
    const seconds = !page.candles.length ? 0 : before > intervalStart(Date.now() / 1000, interval as Interval) ? DATA_CACHE_SECONDS.market : DATA_CACHE_SECONDS.history;
    return Response.json(page, { headers: browserDataHeaders(seconds) });
  } catch (error) { return errorResponse(error, 502); }
}
export async function POST(request: Request) {
  try { const value = await request.json(); validate(value.symbol, value.interval); if (typeof value.tracking !== 'boolean') throw new Error('Invalid archive setting.'); return Response.json({ info: await setHistoryTracking(value.symbol, value.interval, value.tracking) }, { headers: browserDataHeaders(0) }); } catch (error) { return errorResponse(error); }
}
