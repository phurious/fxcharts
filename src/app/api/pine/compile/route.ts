import { NextRequest, NextResponse } from 'next/server';
import type { CustomScriptInput, CustomScriptInputValue, CustomScriptPlot, CustomScriptResult } from '@/lib/types';
import { pineWorkerCall } from '@/server/pine-worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type EnginePlotMeta = { id: string; kind: string; title: string; type: string; overlay: boolean; defaultColor?: string | null };
type EngineInputMeta = { id: string; type: string; title: string; default: CustomScriptInputValue; minval?: number | string; maxval?: number | string; step?: number | string; options?: CustomScriptInputValue[]; group?: string; inline?: string; tooltip?: string; display?: string };
type CompileMeta = {
  plots?: EnginePlotMeta[] | null;
  plotsMeta?: EnginePlotMeta[] | null;
  inputsSchema?: EngineInputMeta[];
  title?: string | null;
  overlay?: boolean | null;
  errors?: { line?: number; col?: number; message?: string }[] | string[];
};

function mapInputs(schema: EngineInputMeta[]): CustomScriptInput[] {
  return schema.map(entry => ({
    id: entry.id, name: entry.title || entry.id, type: entry.type, defval: entry.default,
    ...(typeof entry.minval === 'number' && Number.isFinite(entry.minval) ? { minval: entry.minval } : {}),
    ...(typeof entry.maxval === 'number' && Number.isFinite(entry.maxval) ? { maxval: entry.maxval } : {}),
    ...(typeof entry.step === 'number' && Number.isFinite(entry.step) ? { step: entry.step } : {}),
    ...(entry.options ? { options: entry.options } : {}),
    ...(entry.group ? { group: entry.group } : {}),
    ...(entry.inline ? { inline: entry.inline } : {}),
    ...(entry.tooltip ? { tooltip: entry.tooltip } : {}),
    ...(entry.display ? { display: entry.display } : {}),
  }));
}

function mapPlots(meta: EnginePlotMeta[]): CustomScriptPlot[] {
  return meta
    .filter(entry => entry.kind !== 'hline' && entry.kind !== 'bgcolor' && entry.kind !== 'barcolor')
    .map(entry => ({
      id: entry.id,
      title: entry.title || entry.id,
      style: entry.type === 'plotcandle' ? 'candle' : entry.type === 'plotshape' || entry.type === 'plotchar' || entry.type === 'plotarrow' ? 'shape' : entry.type === 'histogram' ? 'histogram' : 'line',
      color: entry.defaultColor ?? '#2962ff',
      width: 1,
      forceOverlay: entry.overlay,
      // Compile-time schema only: empty series, filled at run time.
      data: [],
    } satisfies CustomScriptPlot));
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const scriptId = typeof body.scriptId === 'string' ? body.scriptId : undefined;
  const source = typeof body.source === 'string' ? body.source : undefined;
  if (!scriptId && !source) return NextResponse.json({ error: 'scriptId or source required' }, { status: 400 });
  try {
    const response = await pineWorkerCall<{ compiled: CompileMeta }>('compile_meta', { scriptId, source });
    const meta = response.compiled ?? {};
    const errors = (meta.errors ?? []) as ({ line?: number; col?: number; message?: string } | string)[];
    if (errors.length) {
      const first = errors[0];
      const detail = typeof first === 'string' ? first : first?.message ?? JSON.stringify(first);
      return NextResponse.json({ error: typeof first === 'object' && first?.line ? `${detail} (line ${first.line}${first.col ? `:${first.col}` : ''})` : detail }, { status: 400 });
    }
    const overlay = typeof meta.overlay === 'boolean' ? meta.overlay : true;
    const result: CustomScriptResult = {
      title: meta.title || scriptId || 'Custom indicator',
      overlay,
      plots: mapPlots(meta.plots ?? meta.plotsMeta ?? []),
      inputs: mapInputs(meta.inputsSchema ?? []),
      bars: 0,
    };
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Pine compile failed' }, { status: 500 });
  }
}
