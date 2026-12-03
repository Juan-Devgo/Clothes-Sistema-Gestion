import type { Awaitable, StatementRunner } from '../shared/statement-runner';
import { translateSqliteError } from './sqlite-errors';
import type { SqliteGate } from './sqlite-gate';

/**
 * Ejecuta lo que piden los repositorios sobre la conexión SQLite: a su turno en
 * la puerta (ver `SqliteGate`) y con los errores de SQLite traducidos a los del
 * dominio.
 */
export class SqliteStatementRunner implements StatementRunner {
  constructor(private readonly gate: SqliteGate) {}

  run<T>(work: () => Awaitable<T>): Promise<T> {
    return this.gate.statement(async () => {
      try {
        return await work();
      } catch (error) {
        throw translateSqliteError(error);
      }
    });
  }
}
