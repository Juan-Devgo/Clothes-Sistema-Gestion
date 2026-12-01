import type { Clock, RateLimiter } from '@/domain/shared/ports';

interface Window {
  count: number;
  resetsAt: number;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  clock: Clock;
}

/** Más ventanas que esto y se limpian las vencidas antes de crear otra */
const SWEEP_THRESHOLD = 1000;

/**
 * Ventana fija por clave, en memoria del proceso. Alcanza para una sola
 * instancia; con varias habría que llevarlo a la base o a Redis.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(private readonly options: RateLimiterOptions) {}

  consume(key: string): boolean {
    const now = this.options.clock.now().getTime();
    const current = this.windows.get(key);

    if (!current || current.resetsAt <= now) {
      if (this.windows.size >= SWEEP_THRESHOLD) this.sweep(now);
      this.windows.set(key, { count: 1, resetsAt: now + this.options.windowMs });
      return true;
    }

    current.count++;
    return current.count <= this.options.limit;
  }

  reset(key: string): void {
    this.windows.delete(key);
  }

  private sweep(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.resetsAt <= now) this.windows.delete(key);
    }
  }
}
