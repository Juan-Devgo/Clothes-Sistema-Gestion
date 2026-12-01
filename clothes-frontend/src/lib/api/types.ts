/** Respuesta de un recurso: `{ data }` */
export interface DataResponse<T> {
  data: T;
}

/**
 * Respuesta de un listado paginado. Es el contrato común de los listados de la
 * API (`?page&pageSize&search&fields&sort&dir`).
 */
export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}
