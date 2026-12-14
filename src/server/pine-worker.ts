import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { enginePython, pineWorkerRequest } from './pine-config';

// Long-lived Python subprocess driving pine/worker.py (Pine engine + DuckDB
// backtest reader) over newline-delimited JSON. The Pine runtime keeps global
// state under RUN_LOCK, so requests are serialized inside the worker.
type Pending = { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void };
type WorkerState = { process: ChildProcessWithoutNullStreams | null; pending: Map<number, Pending>; nextId: number; buffer: string; sig?: string; dead?: Promise<void> };
const root = globalThis as typeof globalThis & { fxchartsPineWorker?: WorkerState };
const state: WorkerState = root.fxchartsPineWorker ??= { process: null, pending: new Map(), nextId: 1, buffer: '' };

function pythonSourceSignature(): string {
  try {
    const w = statSync(join(process.cwd(), 'pine', 'worker.py')).mtimeMs;
    const e = statSync(join(process.cwd(), 'pine', 'engine.py')).mtimeMs;
    return `${w}:${e}`;
  } catch {
    return 'static';
  }
}

export const MAX_PINE_BARS = Number.POSITIVE_INFINITY;

function killWorker() {
  if (!state.process) return;
  const process = state.process;
  state.process = null;
  for (const [, pending] of state.pending) pending.reject(new Error('Pine worker stopped.'));
  state.pending.clear();
  state.buffer = '';
  process.kill();
}

function ensureWorker(): ChildProcessWithoutNullStreams {
  const sig = pythonSourceSignature();
  if (state.process && state.sig && state.sig !== sig && state.pending.size === 0) {
    killWorker();
  }
  if (state.process) return state.process;
  state.sig = sig;
  const child = spawn(enginePython(), [join(process.cwd(), 'pine', 'worker.py')], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child.stderr.on('data', (chunk: Buffer) => { if (process.env.FXCHARTS_DEBUG) console.error('[pine-worker]', chunk.toString()); });
  child.on('error', error => { const failed = state.pending; killWorker(); for (const [, pending] of failed) pending.reject(error instanceof Error ? error : new Error(String(error))); });
  child.on('exit', () => killWorker());
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    state.buffer += chunk;
    for (;;) {
      const line = state.buffer.indexOf('\n');
      if (line < 0) break;
      const message = state.buffer.slice(0, line).trim();
      state.buffer = state.buffer.slice(line + 1);
      if (!message) continue;
      let response: Record<string, unknown>;
      try { response = JSON.parse(message) as Record<string, unknown>; } catch { continue; }
      const id = typeof response.id === 'number' ? response.id : null;
      const pending = id !== null ? state.pending.get(id) : undefined;
      if (id !== null) state.pending.delete(id);
      if (!pending) continue;
      if (response.ok) pending.resolve(response); else pending.reject(new Error(typeof response.error === 'string' && response.error ? response.error : 'Pine worker failed.'));
    }
  });
  state.process = child;
  return child;
}

export async function pineWorkerCall<T extends Record<string, unknown> = Record<string, unknown>>(op: string, params: Record<string, unknown> = {}): Promise<T> {
  const child = ensureWorker();
  const id = state.nextId++;
  const request = pineWorkerRequest(op, params, id);
  if (state.pending.size > 64) throw new Error('Pine worker is busy. Try again shortly.');
  const { promise: result, resolve, reject } = Promise.withResolvers<Record<string, unknown>>();
  state.pending.set(id, { resolve, reject });
  try { child.stdin.write(JSON.stringify(request) + '\n'); } catch (error) { state.pending.delete(id); reject(error instanceof Error ? error : new Error('Pine worker stdin failed')); }
  const timer = setTimeout(() => reject(new Error('Pine worker timed out.')), 120_000);
  try {
    return await result as T;
  } catch (error) {
    state.pending.delete(id);
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('timed out')) killWorker();
    throw error instanceof Error ? error : new Error(message);
  } finally {
    clearTimeout(timer);
  }
}
