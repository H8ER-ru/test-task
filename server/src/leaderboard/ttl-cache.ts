export class TtlCache<T> {
  private entry?: { value: T; expiresAt: number };
  private inflight?: Promise<T>;

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  get enabled(): boolean {
    return this.ttlMs > 0;
  }

  async get(load: () => Promise<T>): Promise<T> {
    if (!this.enabled) return load();
    if (this.entry && this.entry.expiresAt > this.now()) return this.entry.value;
    this.inflight ??= this.reload(load);
    return this.inflight;
  }

  invalidate(): void {
    this.entry = undefined;
  }

  private async reload(load: () => Promise<T>): Promise<T> {
    const startedAt = this.now();
    try {
      const value = await load();
      this.entry = { value, expiresAt: startedAt + this.ttlMs };
      return value;
    } finally {
      this.inflight = undefined;
    }
  }
}
