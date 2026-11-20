/**
 * In-memory cache with expiry.
 *
 * Two jobs:
 *  1. Don't ask TVDB the same question twice within the TTL.
 *  2. If ten Plex requests ask the same question at the same moment, only one
 *     request goes to TVDB and the other nine wait for its answer
 *     ("in-flight de-duplication"). Plex scans fire lots of parallel requests
 *     for the same show, so this matters more than it sounds.
 *
 * Oldest entries are dropped once maxEntries is reached.
 */
interface Entry<T> {
  value: Promise<T>;
  expires: number;
}

export class TtlCache {
  private store = new Map<string, Entry<unknown>>();

  constructor(private maxEntries = 5000) {}

  async getOrLoad<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const hit = this.store.get(key);
    if (hit && hit.expires > now) {
      return hit.value as Promise<T>;
    }

    const value = load();
    this.store.set(key, { value, expires: now + ttlMs });
    this.evictIfFull();

    // Never cache failures: if the load fails, forget it so the next call retries.
    value.catch(() => {
      if (this.store.get(key)?.value === value) this.store.delete(key);
    });
    return value;
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }

  private evictIfFull(): void {
    while (this.store.size > this.maxEntries) {
      // Map keeps insertion order, so the first key is the oldest.
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) break;
      this.store.delete(oldest);
    }
  }
}
