import type { IdGenerator } from '@/domain/shared/ports';

/** UUIDv7: único y ordenado por tiempo, así los índices de SQLite crecen al final */
export class UuidV7Generator implements IdGenerator {
  next(): string {
    return Bun.randomUUIDv7();
  }
}
