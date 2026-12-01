import type { Database } from 'bun:sqlite';
import type { ListQuery } from '@/domain/shared/list-query';
import type { Bindings } from './table';

export type Direction = 'ASC' | 'DESC';

export interface ViewSpec<F extends string, S extends string> {
  /** `SELECT … FROM …` sin `ORDER BY`. Sus columnas son las de la fila de la vista. */
  sql: string;
  /** Expresión (sobre las columnas de la vista) en la que se busca cada campo */
  search: Record<F, string>;
  /** Expresión por la que se ordena cada campo, o el orden completo según la dirección */
  sort: Record<S, string | ((dir: Direction) => string)>;
  /** Orden sin `sort`, y desempate (junto con `id`) */
  defaultOrder: string;
}

/** `100%` se busca literal: los comodines de LIKE se escapan */
function likePattern(search: string): string {
  return `%${search.replaceAll(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/** Solo los parámetros que la consulta usa: con `strict`, sobrar uno es un error */
function bindingsFor(sql: string, params: Bindings): Bindings {
  return Object.fromEntries(Object.entries(params).filter(([name]) => new RegExp(String.raw`\$${name}\b`).test(sql)));
}

/**
 * Vista de lectura de un módulo: una consulta con sus relaciones y conteos,
 * filtrable, ordenable y paginable con el contrato común de listados.
 */
export class View<VRow, F extends string, S extends string> {
  constructor(
    private readonly db: Database,
    private readonly spec: ViewSpec<F, S>,
  ) {}

  private from(where: string[]): string {
    const filter = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
    return `FROM (${this.spec.sql}) AS v${filter}`;
  }

  private orderBy(query: Pick<ListQuery<F, S>, 'sort' | 'dir'>): string {
    if (!query.sort) return `${this.spec.defaultOrder}, id`;

    const dir: Direction = query.dir === 'desc' ? 'DESC' : 'ASC';
    const sort = this.spec.sort[query.sort];
    const primary = typeof sort === 'function' ? sort(dir) : `${sort} ${dir}`;
    return `${primary}, ${this.spec.defaultOrder}, id`;
  }

  findById(id: string): VRow | null {
    return this.db.query<VRow, { id: string }>(`SELECT * ${this.from(['id = $id'])}`).get({ id });
  }

  /** Filas que cumplen `where` (sobre las columnas de la vista), en el orden `order` */
  findWhere(where: string, params: Bindings, order = this.spec.defaultOrder): VRow[] {
    const sql = `SELECT * ${this.from([where])} ORDER BY ${order}, id`;
    return this.db.query<VRow, Bindings>(sql).all(bindingsFor(sql, params));
  }

  page(query: ListQuery<F, S>, params: Bindings = {}): { rows: VRow[]; total: number } {
    const where: string[] = [];
    const bindings: Bindings = { ...params };

    if (query.search) {
      const fields = query.fields.length > 0 ? query.fields : (Object.keys(this.spec.search) as F[]);
      const matches = fields.map((field) => `${this.spec.search[field]} LIKE $search ESCAPE '\\'`);
      where.push(`(${matches.join(' OR ')})`);
      bindings.search = likePattern(query.search);
    }

    const from = this.from(where);
    const countSql = `SELECT COUNT(*) AS total ${from}`;
    const pageSql = `SELECT * ${from} ORDER BY ${this.orderBy(query)} LIMIT $limit OFFSET $offset`;
    const paging = { limit: query.pageSize, offset: (query.page - 1) * query.pageSize };

    const total = this.db.query<{ total: number }, Bindings>(countSql).get(bindingsFor(countSql, bindings))?.total ?? 0;
    const rows = this.db.query<VRow, Bindings>(pageSql).all(bindingsFor(pageSql, { ...bindings, ...paging }));

    return { rows, total };
  }
}
