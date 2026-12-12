export const SESSION_CHECK_TIMEOUT_MS = 8000;

export class SessionTimeoutError extends Error {
  constructor() {
    super('Session check timed out. Check your connection and retry.');
    this.name = 'SessionTimeoutError';
  }
}

/** A single, bounded session check, shared by focus, polling and retry events. */
export class SessionRequest<T> {
  private active: { promise: Promise<T>; cancel: () => void } | null = null;

  constructor(
    private readonly load: (signal: AbortSignal) => Promise<T>,
    private readonly timeoutMs = SESSION_CHECK_TIMEOUT_MS,
  ) {}

  run(): Promise<T> {
    if (this.active) return this.active.promise;
    const controller = new AbortController();
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    let settled = false;
    const finish = (result: { value: T } | { error: unknown }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (this.active === request) this.active = null;
      if ('value' in result) resolve(result.value);
      else reject(result.error);
    };
    const request = {
      promise,
      cancel: () => {
        finish({ error: new DOMException('Session check cancelled', 'AbortError') });
        controller.abort();
      },
    };
    const timer = setTimeout(() => {
      // Settle independently of fetch: suspended/offline requests may ignore abort.
      finish({ error: new SessionTimeoutError() });
      controller.abort();
    }, this.timeoutMs);
    this.active = request;
    Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new DOMException('Session check cancelled', 'AbortError');
      return this.load(controller.signal);
    }).then(value => finish({ value }), error => finish({ error }));
    return promise;
  }

  cancel() { this.active?.cancel(); }
}
