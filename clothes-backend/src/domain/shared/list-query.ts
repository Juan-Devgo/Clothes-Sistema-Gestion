import * as z from 'zod';
import { parseOrThrow } from './validation';

/**
 * Listados paginados
 *
 * Contrato común de los listados de la API: `?page&pageSize&search&fields&sort&dir`
 * → `{ data, total, page, pageSize, pageCount }`. Cada módulo declara qué campos
 * se pueden buscar y ordenar; el resto se rechaza.
 */

export type SortDirection = 'asc' | 'desc';

/** Campos que un listado deja buscar (`searchable`) y ordenar (`sortable`) */
export interface ListSpec<F extends string = string, S extends string = string> {
  searchable: readonly [F, ...F[]];
  sortable: readonly [S, ...S[]];
}

export function listSpec<const F extends string, const S extends string>(
  searchable: readonly [F, ...F[]],
  sortable: readonly [S, ...S[]],
): ListSpec<F, S> {
  return { searchable, sortable };
}

export interface ListQuery<F extends string = string, S extends string = string> {
  page: number;
  pageSize: number;
  /** Texto buscado, ya recortado. Vacío: sin filtro. */
  search: string;
  /** Campos donde buscar. Vacío: todos los de `searchable`. */
  fields: F[];
  /** `null`: el orden por defecto del listado */
  sort: S | null;
  dir: SortDirection;
}

export type ListQueryOf<T> = T extends ListSpec<infer F, infer S> ? ListQuery<F, S> : never;

export interface Page<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export const DEFAULT_PAGE_SIZE = 10;
export const MAX_PAGE_SIZE = 100;

export function toPage<T>(data: T[], total: number, query: Pick<ListQuery, 'page' | 'pageSize'>): Page<T> {
  return { data, total, page: query.page, pageSize: query.pageSize, pageCount: Math.ceil(total / query.pageSize) };
}

function positiveInt(label: string) {
  return z.coerce
    .number(`${label} debe ser un número`)
    .int(`${label} debe ser un número entero`)
    .min(1, `${label} debe ser mayor que cero`);
}

const commaList = z
  .string()
  .default('')
  .transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean));

/** Lee los parámetros de la URL (texto) de un listado */
export function parseListQuery<F extends string, S extends string>(
  spec: ListSpec<F, S>,
  raw: Record<string, string | undefined>,
): ListQuery<F, S> {
  const schema = z.object({
    page: positiveInt('La página').default(1),
    pageSize: positiveInt('El tamaño de página')
      .max(MAX_PAGE_SIZE, `El tamaño de página no puede superar ${MAX_PAGE_SIZE}`)
      .default(DEFAULT_PAGE_SIZE),
    search: z.string().trim().max(128, 'La búsqueda es demasiado larga').default(''),
    fields: commaList.pipe(z.array(z.enum(spec.searchable, 'No se puede buscar en ese campo'))),
    sort: z.enum(spec.sortable, 'No se puede ordenar por ese campo').nullable().default(null),
    dir: z.enum(['asc', 'desc'], 'La dirección debe ser asc o desc').default('asc'),
  });

  return parseOrThrow(schema, raw) as ListQuery<F, S>;
}
