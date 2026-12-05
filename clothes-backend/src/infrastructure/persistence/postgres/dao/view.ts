import type { ListQuery } from '@/domain/shared/list-query';
import { likePattern, type Bindings, type ViewPort } from '../../shared/dao-ports/table';
import type { PostgresDatabase } from '../postgres-database';

export type Direction = 'ASC' | 'DESC';

/**
 * Orden con los `NULL` donde los pone SQLite (el menor valor): primero en
 * `ASC`, al final en `DESC`. Postgres hace lo contrario si no se dice.
 */
export function ordered(expression: string, dir: Direction = 'ASC'): string {
  return `${expression} ${dir} NULLS ${dir === 'ASC' ? 'FIRST' : 'LAST'}`;
}

/** Orden sin distinguir mayúsculas (ASCII, como NOCASE de SQLite: las columnas son `COLLATE "C"`) */
export function nocase(expression: string, dir: Direction = 'ASC'): string {
  return ordered(`lower(${expression})`, dir);
}

/** Columna con el total del listado que `page` agrega a cada fila y luego quita */
const PAGE_TOTAL = 'page_total_count';

function withoutTotal<VRow>(row: VRow & { [PAGE_TOTAL]: number }): VRow {
  const { [PAGE_TOTAL]: _total, ...rest } = row;
  return rest as VRow;
}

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

/**
 * Vista de lectura de un módulo: una consulta con sus relaciones y conteos,
 * filtrable, ordenable y paginable con el contrato común de listados. Da las
 * mismas filas, en el mismo orden, que la `View` de SQLite.
 */
export class View<VRow, F extends string, S extends string> implements ViewPort<VRow, F, S> {
  constructor(
    private readonly db: PostgresDatabase,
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
    const primary = typeof sort === 'function' ? sort(dir) : ordered(sort, dir);
    return `${primary}, ${this.spec.defaultOrder}, id`;
  }

  findById(id: string): Promise<VRow | null> {
    return this.db.get<VRow>(`SELECT * ${this.from(['id = :id'])}`, { id });
  }

  /** Filas que cumplen `where` (sobre las columnas de la vista), en el orden `order` */
  findWhere(where: string, params: Bindings, order = this.spec.defaultOrder): Promise<VRow[]> {
    return this.db.all<VRow>(`SELECT * ${this.from([where])} ORDER BY ${order}, id`, params);
  }

  async page(query: ListQuery<F, S>, params: Bindings = {}): Promise<{ rows: VRow[]; total: number }> {
    const where: string[] = [];
    const bindings: Bindings = { ...params };

    if (query.search) {
      const fields = query.fields.length > 0 ? query.fields : (Object.keys(this.spec.search) as F[]);
      // ILIKE con "C" pliega solo ASCII, igual que LIKE de SQLite
      // Sin `ESCAPE '\'`: la barra ya es el escape por defecto de Postgres, y la
      // Data API lee `'\'` como texto sin cerrar y deja sin enlazar el `:search` siguiente.
      const matches = fields.map((field) => `${this.spec.search[field]} ILIKE :search`);
      where.push(`(${matches.join(' OR ')})`);
      bindings.search = likePattern(query.search);
    }

    const from = this.from(where);
    const offset = (query.page - 1) * query.pageSize;
    // El total viaja en cada fila (`COUNT(*) OVER ()` cuenta antes del LIMIT): una sola
    // sentencia por página, que con la Data API es una llamada HTTP menos.
    const counted = await this.db.all<VRow & { [PAGE_TOTAL]: number }>(
      `SELECT v.*, COUNT(*) OVER () AS ${PAGE_TOTAL} ${from} ORDER BY ${this.orderBy(query)} LIMIT CAST(:limit AS integer) OFFSET CAST(:offset AS integer)`,
      { ...bindings, limit: query.pageSize, offset },
    );

    const [first] = counted;
    if (first) return { rows: counted.map(withoutTotal), total: first[PAGE_TOTAL] };
    // Página vacía: no hay fila que traiga el total. En la primera es 0; más allá del final se cuenta.
    if (offset === 0) return { rows: [], total: 0 };
    const total = (await this.db.get<{ total: number }>(`SELECT COUNT(*) AS total ${from}`, bindings))?.total ?? 0;
    return { rows: [], total };
  }
}
