/** In-memory stand-in for the Workers rate limiting binding (fixed window per key) */
export class MemoryRateLimit {
  private hits = new Map<string, { n: number; until: number }>();

  constructor(
    private limitPerWindow: number,
    private windowSeconds: number,
  ) {}

  async limit({ key }: { key: string }): Promise<{ success: boolean }> {
    const now = Date.now();
    const cur = this.hits.get(key);
    if (!cur || cur.until <= now) {
      this.hits.set(key, { n: 1, until: now + this.windowSeconds * 1000 });
      if (this.hits.size > 50_000) this.sweep(now);
      return { success: true };
    }
    cur.n++;
    return { success: cur.n <= this.limitPerWindow };
  }

  private sweep(now: number) {
    for (const [k, v] of this.hits) if (v.until <= now) this.hits.delete(k);
  }
}
