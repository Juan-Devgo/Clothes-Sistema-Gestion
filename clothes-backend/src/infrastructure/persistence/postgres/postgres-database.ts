import type { TransactionRunner } from '@/domain/shared/ports';
import type { Awaitable, StatementRunner } from '../shared/statement-runner';
import { TransactionScope, type TransactionDriver } from '../transaction-scope';
import type { SqlClient, SqlParams, SqlRow } from './client/sql-client';
import { translatePostgresError } from './postgres-errors';

/** BEGIN / COMMIT / ROLLBACK del cliente: el asa es el id de la transacción */
class ClientDriver implements TransactionDriver<string> {
  constructor(private readonly client: SqlClient) {}

  begin(): Promise<string> {
    return this.client.begin();
  }

  commit(transactionId: string): Promise<void> {
    return this.client.commit(transactionId);
  }

  rollback(transactionId: string): Promise<void> {
    return this.client.rollback(transactionId);
  }
}

/**
 * Conexión lógica a Postgres que usan los DAO. Cada sentencia corre en la
 * transacción del contexto asíncrono, si la hay (`TransactionScope` sin
 * serializar: cada transacción tiene su propia sesión en el motor), o en modo
 * autocommit. Una por cliente: la comparten DAO, repositorios y transacciones.
 */
export class PostgresDatabase {
  private readonly scope: TransactionScope<string>;

  constructor(readonly client: SqlClient) {
    this.scope = new TransactionScope(new ClientDriver(client), { serialize: false });
  }

  /** Filas de una consulta */
  async all<R = SqlRow>(sql: string, params?: SqlParams): Promise<R[]> {
    return (await this.client.query<R>(sql, params, this.scope.handle())).rows;
  }

  /** La primera fila, o `null` */
  async get<R = SqlRow>(sql: string, params?: SqlParams): Promise<R | null> {
    return (await this.all<R>(sql, params))[0] ?? null;
  }

  /** Ejecuta una escritura; devuelve cuántas filas tocó (sin contar cascadas) */
  async run(sql: string, params?: SqlParams): Promise<number> {
    return (await this.client.query(sql, params, this.scope.handle())).affected;
  }

  /** Atómico: abre una transacción o, dentro de una, solo ejecuta el trabajo */
  transaction<T>(work: () => Promise<T>): Promise<T> {
    return this.scope.run(work);
  }
}

/** Transacciones de Postgres para los casos de uso; ver `TransactionRunner` */
export class PostgresTransactionRunner implements TransactionRunner {
  constructor(private readonly db: PostgresDatabase) {}

  run<T>(work: () => Promise<T>): Promise<T> {
    return this.db.transaction(work);
  }
}

/** Ejecuta lo que piden los repositorios y traduce los errores de Postgres a los del dominio */
export class PostgresStatementRunner implements StatementRunner {
  async run<T>(work: () => Awaitable<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw translatePostgresError(error);
    }
  }
}
