import type { Database } from 'bun:sqlite';
import { TransactionScope, type TransactionDriver } from '../transaction-scope';

/** BEGIN / COMMIT / ROLLBACK sobre la única conexión; no hace falta ningún asa */
class SqliteDriver implements TransactionDriver<void> {
  constructor(private readonly db: Database) {}

  async begin(): Promise<void> {
    this.db.run('BEGIN');
  }

  async commit(): Promise<void> {
    this.db.run('COMMIT');
  }

  async rollback(): Promise<void> {
    this.db.run('ROLLBACK');
  }
}

/**
 * Puerta de una conexión SQLite. bun:sqlite es síncrono, pero el trabajo de
 * una transacción cruza `await`, y mientras espera pueden ejecutarse las
 * consultas de otra petición **en la misma conexión**: verían lo que la
 * transacción aún no firmó, o se perderían si se deshace. La puerta lo impide:
 *
 * - las transacciones corren de una en una;
 * - toda operación de un repositorio pasa por `statement`: la que llega desde
 *   fuera de la transacción abierta espera a que esta termine, y mientras corre
 *   ninguna transacción empieza (aunque la operación cruce `await`);
 * - lo que corre dentro de la transacción (su contexto asíncrono) pasa directo.
 *
 * Debe haber una sola puerta por conexión: la comparten todos los repositorios
 * y el `SqliteTransactionRunner`.
 */
export class SqliteGate {
  private readonly scope: TransactionScope<void>;

  constructor(db: Database) {
    this.scope = new TransactionScope(new SqliteDriver(db), { serialize: true });
  }

  /** Transacción atómica del trabajo; ver `TransactionScope.run` */
  transaction<T>(work: () => Promise<T>): Promise<T> {
    return this.scope.run(work);
  }

  /** Una operación sobre la conexión, a su turno; ver `TransactionScope.statement` */
  statement<T>(statement: () => T | Promise<T>): Promise<T> {
    return this.scope.statement(statement);
  }
}
