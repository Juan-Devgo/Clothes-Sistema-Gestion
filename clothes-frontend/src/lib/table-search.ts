import { stripSearchParams } from '@tanstack/react-router';
import * as z from 'zod';
import type { Query } from './api/client';

/** Filas por página que ofrecen las tablas (las mismas de la app anterior) */
export const PAGE_SIZES = [10, 15, 20, 25, 30] as const;

const pageSize = z.coerce
  .number()
  .refine((value) => (PAGE_SIZES as readonly number[]).includes(value))
  .catch(PAGE_SIZES[0]);

/**
 * Estado de una tabla guardado en la URL (`?page=2&search=ana`).
 *
 * Un valor inválido vuelve al valor por defecto en lugar de romper la página:
 * la URL la puede escribir cualquiera.
 */
export const tableSearchSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  pageSize,
  search: z.string().catch(''),
  /** Campos en los que se busca; sin valor, el backend busca en todos */
  fields: z.array(z.string()).optional().catch(undefined),
  sort: z.string().optional().catch(undefined),
  dir: z.enum(['asc', 'desc']).catch('asc'),
});

export type TableSearch = z.output<typeof tableSearchSchema>;

export const DEFAULT_TABLE_SEARCH: TableSearch = tableSearchSchema.parse({});

/**
 * Opciones para una ruta con tabla del servidor: valida la URL y saca de ella
 * lo que vale lo mismo que el valor por defecto (URLs cortas).
 *
 * `createRoute({ path: 'customers', ...tableSearchRoute, component })`
 */
export const tableSearchRoute = {
  validateSearch: tableSearchSchema,
  search: { middlewares: [stripSearchParams<TableSearch>(DEFAULT_TABLE_SEARCH)] },
};

/** Parámetros del listado para la API; omite lo que no aplica */
export function toListQuery(search: TableSearch): Query {
  const query: Query = { page: search.page, pageSize: search.pageSize };
  const text = search.search.trim();
  if (text) query.search = text;
  if (search.fields?.length) query.fields = search.fields;
  if (search.sort) {
    query.sort = search.sort;
    query.dir = search.dir;
  }
  return query;
}
