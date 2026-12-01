import type { Database } from 'bun:sqlite';
import type { TransactionRunner } from '@/domain/shared/ports';

/**
 * `db.transaction` de bun:sqlite: BEGIN/COMMIT y ROLLBACK si el trabajo lanza.
 * Anidado, usa SAVEPOINT, así que un caso de uso puede llamar a otro.
 */
export class SqliteTransactionRunner implements TransactionRunner {
  constructor(private readonly db: Database) {}

  run<T>(work: () => T): T {
    return this.db.transaction(work)();
  }
}
