import { spawnSync } from 'node:child_process';

// Python interpreter that runs pine/worker.py. FXCHARTS_PINE_PYTHON overrides
// the default (whatever `python` resolves to on this machine, numpy+duckdb
// required). Validated at module load with a tiny interpreter probe.
let cachedPython: string | null = null;

function probe(python: string): boolean {
  try {
    const result = spawnSync(python, ['-c', 'import sys, json; import duckdb; print(json.dumps(list(sys.version_info)[:2]))'], { timeout: 15_000, windowsHide: true, encoding: 'utf8' });
    if (result.status !== 0) return false;
    const [major, minor] = JSON.parse(result.stdout.trim()) as [number, number];
    return major === 3 && minor >= 10;
  } catch { return false; }
}

export function enginePython(): string {
  if (cachedPython) return cachedPython;
  const candidates = [process.env.FXCHARTS_PINE_PYTHON, 'python', 'python3'].filter((value): value is string => !!value);
  for (const candidate of candidates) {
    if (probe(candidate)) { cachedPython = candidate; return candidate; }
  }
  throw new Error('No Python with duckdb found for the Pine engine. Install Python 3.10+ with duckdb, or set FXCHARTS_PINE_PYTHON.');
}

export function pineWorkerRequest(op: string, params: Record<string, unknown>, id: number) {
  return { id, op, params };
}
