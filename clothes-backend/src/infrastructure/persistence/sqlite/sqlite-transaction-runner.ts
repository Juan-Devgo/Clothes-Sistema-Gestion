import type { TransactionRunner } from '@/domain/shared/ports';
import type { SqliteGate } from './sqlite-gate';

/**
 * Transacciones sobre SQLite: BEGIN/COMMIT y ROLLBACK si el trabajo rechaza.
 * Las serializa la puerta de la conexión (ver `SqliteGate`); un `run` anidado
 * dentro de otro solo ejecuta el trabajo.
 */
export class SqliteTransactionRunner implements TransactionRunner {
  constructor(private readonly gate: SqliteGate) {}

  run<T>(work: () => Promise<T>): Promise<T> {
    return this.gate.transaction(work);
  }
}
