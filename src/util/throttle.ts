/**
 * Limits how hard we hit TVDB:
 *  - at most `maxConcurrent` requests in flight at once
 *  - at least `minIntervalMs` between starting any two requests
 *
 * TVDB doesn't publish numeric rate limits, so these are self-imposed manners.
 */
export class Throttle {
  private active = 0;
  private queue: Array<() => void> = [];
  private lastStart = 0;

  constructor(private maxConcurrent: number, private minIntervalMs: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active++;
    } else {
      // Wait for a running task to hand its slot directly to us.
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    const wait = this.lastStart + this.minIntervalMs - Date.now();
    this.lastStart = Math.max(Date.now(), this.lastStart + this.minIntervalMs);
    if (wait > 0) await sleep(wait);
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next(); // pass the slot on; active count stays the same
    } else {
      this.active--;
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
