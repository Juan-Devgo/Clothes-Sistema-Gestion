import { idList, type Bindings, type TablePort } from '../../shared/dao-ports/table';
import type { PostgresDatabase } from '../postgres-database';

/**
 * Lista de ids como parámetro (`idList`): `id IN (SELECT jsonb_array_elements_text(…))`.
 * El parámetro pasa por `text`: con `CAST(:ids AS jsonb)` Postgres lo infiere `jsonb` y `Bun.sql`
 * vuelve a codificar el texto como JSON, así que llegaría un string y no la lista.
 */
export const ID_LIST = 'SELECT jsonb_array_elements_text(CAST(CAST(:ids AS text) AS jsonb))';

/**
 * SQL de escritura y de lectura por id de una tabla con `id`, `created_at` y
 * `updated_at`. Las consultas se arman una sola vez con la lista de columnas.
 */
export class Table<Row extends { id: string }> implements TablePort<Row> {
  private readonly selectSql: string;
  private readonly upsertSql: string;

  /**
   * @param order `ORDER BY` de `findAll` (orden de exportación); desempata por `id`
   */
  constructor(
    private readonly db: PostgresDatabase,
    readonly name: string,
    private readonly columns: readonly (keyof Row & string)[],
    private readonly order: string,
  ) {
    const list = columns.join(', ');
    const values = columns.map((column) => `:${column}`).join(', ');
    const updates = columns
      .filter((column) => column !== 'id' && column !== 'created_at')
      .map((column) => `${column} = EXCLUDED.${column}`)
      .join(', ');

    this.selectSql = `SELECT ${list} FROM ${name}`;
    // Upsert por id: un choque con otra columna única sigue siendo un error
    this.upsertSql = `INSERT INTO ${name} (${list}) VALUES (${values}) ON CONFLICT (id) DO UPDATE SET ${updates}`;
  }

  /** Inserta o actualiza; `created_at` se conserva al actualizar */
  async upsert(row: Row): Promise<void> {
    const bindings: Bindings = {};
    for (const column of this.columns) bindings[column] = row[column] as Bindings[string];
    await this.db.run(this.upsertSql, bindings);
  }

  findById(id: string): Promise<Row | null> {
    return this.db.get<Row>(`${this.selectSql} WHERE id = :id`, { id });
  }

  /** Todas, o solo las de `ids` */
  findAll(ids?: readonly string[]): Promise<Row[]> {
    const order = `ORDER BY ${this.order}, id`;
    if (ids === undefined) return this.db.all<Row>(`${this.selectSql} ${order}`);
    return this.db.all<Row>(`${this.selectSql} WHERE id IN (${ID_LIST}) ${order}`, { ids: idList(ids) });
  }

  async count(): Promise<number> {
    return (await this.db.get<{ total: number }>(`SELECT COUNT(*) AS total FROM ${this.name}`))?.total ?? 0;
  }

  /** Devuelve cuántas filas borró; Postgres no cuenta las cascadas */
  deleteById(id: string): Promise<number> {
    return this.db.run(`DELETE FROM ${this.name} WHERE id = :id`, { id });
  }

  deleteByIds(ids: readonly string[]): Promise<number> {
    return this.db.run(`DELETE FROM ${this.name} WHERE id IN (${ID_LIST})`, { ids: idList(ids) });
  }

  deleteAll(): Promise<number> {
    return this.db.run(`DELETE FROM ${this.name}`);
  }
}
