import { requestJson } from './client-request';
import type { Workspace } from './types';

export const WORKSPACE_RESTORE_TIMEOUT_MS = 8000;
export type WorkspaceResponse = { workspace: Workspace | null; updatedAt: number | null; version?: number };
export class WorkspaceRestoreTimeoutError extends Error {
  constructor() { super('Workspace restore timed out.'); this.name = 'WorkspaceRestoreTimeoutError'; }
}

/** Settle even when a suspended browser request does not respond to abort. */
export function restoreWorkspace(signal: AbortSignal, timeoutMs = WORKSPACE_RESTORE_TIMEOUT_MS): Promise<WorkspaceResponse> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let settled = false, timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error: unknown, value?: WorkspaceResponse) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal.removeEventListener('abort', cancel);
      if (error) reject(error); else resolve(value!);
    };
    const cancel = () => { finish(new DOMException('Workspace restore cancelled', 'AbortError')); controller.abort(); };
    if (signal.aborted) { cancel(); return; }
    signal.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => { finish(new WorkspaceRestoreTimeoutError()); controller.abort(); }, timeoutMs);
    Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new DOMException('Workspace restore cancelled', 'AbortError');
      return requestJson<WorkspaceResponse>('/api/workspace', { signal: controller.signal });
    }).then(value => finish(null, value), error => finish(error));
  });
}

/** Preserve edits made while restoring, keeping untouched cloud fields.
 * Drawing edits are reconciled separately against their cached baseline. */
export function mergeRestoreEdits(cloud: Workspace, initial: Workspace, current: Workspace): Workspace {
  const edits: Partial<Workspace> = {};
  for (const key of Object.keys(current) as (keyof Workspace)[]) {
    if (key === 'drawings' || JSON.stringify(initial[key]) === JSON.stringify(current[key])) continue;
    Object.assign(edits, { [key]: current[key] });
  }
  return { ...cloud, ...edits };
}
