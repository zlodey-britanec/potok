export class EventRateLimiter {
  private readonly events = new Map<string, number[]>();

  public allow(key: string, limit: number, intervalMs: number, currentTime = Date.now()): boolean {
    const cutoff = currentTime - intervalMs;
    const recent = (this.events.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
    if (recent.length >= limit) {
      this.events.set(key, recent);
      return false;
    }
    recent.push(currentTime);
    this.events.set(key, recent);
    return true;
  }

  public clearPrefix(prefix: string): void {
    for (const key of this.events.keys()) if (key.startsWith(prefix)) this.events.delete(key);
  }
}
