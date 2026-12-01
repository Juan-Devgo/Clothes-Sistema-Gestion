import type { Database, SQLQueryBindings } from 'bun:sqlite';

type Scalar = Exclude<SQLQueryBindings, Record<string, unknown>>;

/** Parámetros con nombre de una consulta */
export type Bindings = Record<string, Scalar>;

/** Lista de ids como parámetro: `id IN (SELECT value FROM json_each($ids))` */
export const ID_LIST = 'SELECT value FROM json_each($ids)';

export function idList(ids: readonly string[]): string {
  return JSON.stringify(ids);
}

/**
 * SQL de escritura y de lectura por id de una tabla con `id`, `created_at` y
 * `updated_at`. Las consultas se arman una sola vez con la lista de columnas.
 */
export class Table<Row extends { id: string }> {
  private readonly selectSql: string;
  private readonly upsertSql: string;

  /**
   * @param order `ORDER BY` de `findAll` (orden de exportación)
   */
  constructor(
    private readonly db: Database,
    readonly name: string,
    private readonly columns: readonly (keyof Row & string)[],
    private readonly order: string,
  ) {
    const list = columns.join(', ');
    const values = columns.map((column) => `$${column}`).join(', ');
    const updates = columns
      .filter((column) => column !== 'id' && column !== 'created_at')
      .map((column) => `${column} = excluded.${column}`)
      .join(', ');

    this.selectSql = `SELECT ${list} FROM ${name}`;
    // Upsert por id: un choque con otra columna única sigue siendo un error
    this.upsertSql = `INSERT INTO ${name} (${list}) VALUES (${values}) ON CONFLICT (id) DO UPDATE SET ${updates}`;
  }

  /** Inserta o actualiza; `created_at` se conserva al actualizar */
  upsert(row: Row): void {
    const bindings: Bindings = {};
    for (const column of this.columns) bindings[column] = row[column] as Scalar;
    this.db.query(this.upsertSql).run(bindings);
  }

  findById(id: string): Row | null {
    return this.db.query<Row, { id: string }>(`${this.selectSql} WHERE id = $id`).get({ id });
  }

  /** Todas, o solo las de `ids` */
  findAll(ids?: readonly string[]): Row[] {
    if (ids === undefined) return this.db.query<Row, []>(`${this.selectSql} ORDER BY ${this.order}`).all();
    return this.db
      .query<Row, { ids: string }>(`${this.selectSql} WHERE id IN (${ID_LIST}) ORDER BY ${this.order}`)
      .all({ ids: idList(ids) });
  }

  count(): number {
    return this.db.query<{ total: number }, []>(`SELECT COUNT(*) AS total FROM ${this.name}`).get()?.total ?? 0;
  }

  // Se cuentan las filas devueltas: `changes` también suma los borrados en cascada
  /** Devuelve cuántas filas borró */
  deleteById(id: string): number {
    return this.db.query(`DELETE FROM ${this.name} WHERE id = $id RETURNING id`).all({ id }).length;
  }

  deleteByIds(ids: readonly string[]): number {
    return this.db
      .query(`DELETE FROM ${this.name} WHERE id IN (${ID_LIST}) RETURNING id`)
      .all({ ids: idList(ids) }).length;
  }

  deleteAll(): number {
    return this.db.query(`DELETE FROM ${this.name} RETURNING id`).all().length;
  }
}
