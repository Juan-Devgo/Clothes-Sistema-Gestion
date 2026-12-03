import { SQL, type ReservedSQL } from 'bun';
import { compileNamedParams, valuesFor } from './named-params';
import type { QueryResult, SqlClient, SqlParams, SqlRow, SqlValue } from './sql-client';
import { toSafeNumber } from './values';

export interface BunSqlClientOptions {
  /** `postgres://usuario:clave@host:5432/base` */
  url: string;
  /** Esquema de trabajo (`search_path`) de cada conexión; los tests usan uno propio */
  searchPath?: string;
  /** Conexiones del pool */
  max?: number;
}

/** `int8` llega como `bigint` (`bigint: true`); lo demás ya tiene el tipo de JS que corresponde */
function normalize(value: unknown): SqlValue {
  if (typeof value === 'bigint') return toSafeNumber(value);
  return value as SqlValue;
}

function normalizeRow(row: Record<string, unknown>): SqlRow {
  const normalized: SqlRow = {};
  for (const [column, value] of Object.entries(row)) normalized[column] = normalize(value);
  return normalized;
}

/**
 * Postgres por `Bun.sql`, para un servidor con URL (tests, desarrollo local).
 * Cada transacción reserva una conexión del pool hasta que firma o se deshace.
 */
export class BunSqlClient implements SqlClient {
  private readonly sql: SQL;
  private readonly transactions = new Map<string, ReservedSQL>();

  constructor({ url, searchPath, max }: BunSqlClientOptions) {
    this.sql = new SQL({
      url,
      max,
      // Sin esto `int8` llega como texto y no se distingue de una columna de texto
      bigint: true,
      ...(searchPath && { connection: { search_path: searchPath } }),
    });
  }

  async query<R = SqlRow>(sql: string, params?: SqlParams, transactionId?: string): Promise<QueryResult<R>> {
    const connection = transactionId === undefined ? this.sql : this.connectionOf(transactionId);
    const { text, names } = compileNamedParams(sql);
    const result = await connection.unsafe<Record<string, unknown>[]>(text, valuesFor(names, params));
    return { rows: result.map((row) => normalizeRow(row) as R), affected: result.count };
  }

  async begin(): Promise<string> {
    const reserved = await this.sql.reserve();
    try {
      await reserved.unsafe('BEGIN');
    } catch (error) {
      await reserved.release();
      throw error;
    }
    const id = crypto.randomUUID();
    this.transactions.set(id, reserved);
    return id;
  }

  commit(transactionId: string): Promise<void> {
    return this.finish(transactionId, 'COMMIT');
  }

  rollback(transactionId: string): Promise<void> {
    return this.finish(transactionId, 'ROLLBACK');
  }

  async close(): Promise<void> {
    await this.sql.close();
  }

  private connectionOf(transactionId: string): ReservedSQL {
    const connection = this.transactions.get(transactionId);
    if (!connection) throw new Error(`La transacción ${transactionId} no está abierta`);
    return connection;
  }

  /** Cierra la transacción y devuelve su conexión al pool, aunque el cierre falle */
  private async finish(transactionId: string, statement: 'COMMIT' | 'ROLLBACK'): Promise<void> {
    const connection = this.connectionOf(transactionId);
    this.transactions.delete(transactionId);
    try {
      await connection.unsafe(statement);
    } finally {
      await connection.release();
    }
  }
}
