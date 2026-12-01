import { api, type Query } from './client';
import type { DataResponse, Paginated } from './types';

/** Lo mínimo que tiene todo registro de la API */
export interface Identified {
  id: string;
}

/**
 * Cliente de un módulo con listado (`resourceRoutes` del backend):
 * `GET /` paginado, `GET|PATCH|DELETE /:id`, `POST /`.
 */
export interface ResourceApi<T extends Identified, C, U = Partial<C>> {
  /** Raíz de las query keys del módulo: invalidarla refresca todo lo suyo */
  key: readonly [string];
  path: string;
  list: (query: Query, signal?: AbortSignal) => Promise<Paginated<T>>;
  get: (id: string, signal?: AbortSignal) => Promise<T>;
  create: (body: C) => Promise<T>;
  update: (id: string, body: U) => Promise<T>;
  remove: (id: string) => Promise<void>;
  /** Mismos cambios a todos los `ids` (todo o nada) */
  updateMany: (ids: readonly string[], changes: U) => Promise<{ updated: number }>;
  removeMany: (ids: readonly string[]) => Promise<{ deleted: number }>;
  /** Registros para Excel: los `ids` o, sin ellos, todos */
  exportRows: (ids?: readonly string[]) => Promise<unknown[]>;
  /** Carga desde Excel; `replace` borra todo antes y exige `confirm` = total actual */
  importRows: (body: ImportBody) => Promise<{ created: number; deleted: number }>;
}

export interface ImportBody {
  rows: readonly Record<string, unknown>[];
  mode: 'append' | 'replace';
  confirm?: number;
}

export const dataOf = <T>(response: DataResponse<T>) => response.data;

export function resourceApi<T extends Identified, C, U = Partial<C>>(path: string): ResourceApi<T, C, U> {
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  return {
    key: [path.slice(1)],
    path,
    list: (query, signal) => api.get<Paginated<T>>(path, { query, signal }),
    get: (id, signal) => api.get<DataResponse<T>>(one(id), { signal }).then(dataOf),
    create: (body) => api.post<DataResponse<T>>(path, body).then(dataOf),
    update: (id, body) => api.patch<DataResponse<T>>(one(id), body).then(dataOf),
    remove: (id) => api.delete(one(id)),
    updateMany: (ids, changes) => api.patch<DataResponse<{ updated: number }>>(`${path}/bulk`, { ids, changes }).then(dataOf),
    removeMany: (ids) => api.delete<DataResponse<{ deleted: number }>>(`${path}/bulk`, { body: { ids } }).then(dataOf),
    exportRows: (ids) => api.get<DataResponse<unknown[]>>(`${path}/export`, { query: { ids } }).then(dataOf),
    importRows: (body) => api.post<DataResponse<{ created: number; deleted: number }>>(`${path}/import`, body).then(dataOf),
  };
}
