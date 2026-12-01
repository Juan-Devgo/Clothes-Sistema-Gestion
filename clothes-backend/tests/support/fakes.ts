import type { Clock, IdGenerator } from '@/domain/shared/ports';

export class FixedClock implements Clock {
  constructor(private current = new Date('2026-07-01T15:00:00.000Z')) {}

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export class SequentialIds implements IdGenerator {
  private count = 0;

  constructor(private readonly prefix = 'id') {}

  next(): string {
    // Con relleno, para que ordenen como los UUID v7: por orden de creación
    return `${this.prefix}-${String(++this.count).padStart(4, '0')}`;
  }
}
