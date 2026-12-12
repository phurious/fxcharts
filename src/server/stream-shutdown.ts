/** Close long-lived HTTP responses before Next waits for server.close(). */
export class StreamShutdown {
  private closing = false;
  private callbacks = new Set<() => void>();
  register(close: () => void) {
    if (this.closing) { close(); return () => {}; }
    this.callbacks.add(close);
    return () => { this.callbacks.delete(close); };
  }
  shutdown() {
    if (this.closing) return;
    this.closing = true;
    const callbacks = [...this.callbacks]; this.callbacks.clear();
    for (const close of callbacks) { try { close(); } catch { /* Close remaining responses too. */ } }
  }
}

const shared = globalThis as typeof globalThis & { firstChartViewStreamShutdown?: StreamShutdown };
if (!shared.firstChartViewStreamShutdown) {
  const registry = shared.firstChartViewStreamShutdown = new StreamShutdown();
  process.on('SIGTERM', () => registry.shutdown());
  process.on('SIGINT', () => registry.shutdown());
}
export const registerStreamShutdown = (close: () => void) => shared.firstChartViewStreamShutdown!.register(close);
