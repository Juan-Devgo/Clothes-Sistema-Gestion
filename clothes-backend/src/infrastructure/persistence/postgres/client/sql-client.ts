/** Valor de un parámetro o de una columna, igual con los dos clientes */
export type SqlValue = string | number | boolean | null;

/** Parámetros con nombre: `:nombre` en el SQL, `{ nombre }` aquí */
export type SqlParams = Record<string, SqlValue>;

/** Fila de un resultado, ya con los tipos de JS normalizados */
export type SqlRow = Record<string, SqlValue>;

export interface QueryResult<R> {
  rows: R[];
  /** Filas escritas por un INSERT/UPDATE/DELETE (sin cascadas), o leídas por un SELECT */
  affected: number;
}

/**
 * Lo mínimo que la persistencia necesita de Postgres. Hay dos clientes
 * intercambiables: `DataApiClient` (Aurora por la RDS Data API, sin VPC) y
 * `BunSqlClient` (`Bun.sql` contra un Postgres con URL, para tests y local).
 *
 * Los dos entregan los mismos tipos de JS: enteros (también `int8` y
 * `numeric`) como `number` mientras quepan sin perder precisión, booleanos,
 * texto y `null`. Una sola sentencia por llamada.
 */
export interface SqlClient {
  /** Ejecuta una sentencia; con `transactionId`, dentro de esa transacción */
  query<R = SqlRow>(sql: string, params?: SqlParams, transactionId?: string): Promise<QueryResult<R>>;
  /** Abre una transacción y devuelve su id */
  begin(): Promise<string>;
  commit(transactionId: string): Promise<void>;
  rollback(transactionId: string): Promise<void>;
  /** Libera las conexiones; después no se puede usar */
  close(): Promise<void>;
}
