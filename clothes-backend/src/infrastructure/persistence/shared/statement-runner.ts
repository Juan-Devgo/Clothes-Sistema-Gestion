/** Lo que devuelve un DAO: síncrono en SQLite, una promesa en Postgres */
export type Awaitable<T> = T | Promise<T>;

/**
 * Cómo un adaptador ejecuta lo que un repositorio pide a sus DAO. Los
 * repositorios son comunes a los dos motores; esta pieza es lo que cambia.
 */
export interface StatementRunner {
  /**
   * Corre `work` (una o varias llamadas a DAO) y traduce las violaciones de
   * restricciones a `DuplicateKeyError` / `ForeignKeyError` del dominio.
   *
   * - SQLite: espera su turno en la puerta de la conexión y lo conserva hasta
   *   terminar, así que los pasos de `work` no se mezclan con una transacción ajena.
   * - Postgres: corre en la transacción del contexto asíncrono, si la hay, o en
   *   modo autocommit.
   */
  run<T>(work: () => Awaitable<T>): Promise<T>;
}
