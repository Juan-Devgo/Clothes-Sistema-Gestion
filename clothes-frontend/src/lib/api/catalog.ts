import { queryOptions } from '@tanstack/react-query';
import { api } from './client';
import { dataOf } from './resource';
import type { DataResponse } from './types';

/** Valor de un catálogo fijo del backend (estados, métodos de pago) */
export interface CatalogEntry {
  code: string;
  label: string;
  description?: string | null;
}

/** `GET /supplies/states` y similares; no cambian mientras corre la app */
export const catalogQuery = <E extends CatalogEntry = CatalogEntry>(path: string) =>
  queryOptions({
    queryKey: ['catalog', path],
    queryFn: ({ signal }) => api.get<DataResponse<E[]>>(path, { signal }).then(dataOf),
    staleTime: Infinity,
  });

export const toOptions = (entries: readonly CatalogEntry[] = []) => entries.map((entry) => ({ value: entry.code, label: entry.label }));
