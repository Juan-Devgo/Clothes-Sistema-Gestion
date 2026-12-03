import type { ListQuery } from '@/domain/shared/list-query';
import type { Awaitable } from '../statement-runner';

/** Valor de un parámetro con nombre: los dos motores los aceptan tal cual */
export type Scalar = string | number | boolean | null;

/** Parámetros con nombre de una consulta (`$nombre` en SQLite, `:nombre` en Postgres) */
export type Bindings = Record<string, Scalar>;

/** `100%` se busca literal: los comodines de LIKE se escapan con `\` */
export function likePattern(search: string): string {
  return `%${search.replaceAll(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/** Lista de ids como un solo parámetro: un arreglo JSON que el SQL desarma */
export function idList(ids: readonly string[]): string {
  return JSON.stringify(ids);
}

/**
 * Escritura y lectura por id de una tabla con `id`, `created_at` y
 * `updated_at`. Cada motor la implementa con su SQL (`Table` en su `dao/`).
 */
export interface TablePort<Row extends { id: string }> {
  /** Inserta o actualiza por id; `created_at` se conserva al actualizar */
  upsert(row: Row): Awaitable<void>;
  findById(id: string): Awaitable<Row | null>;
  /** Todas, o solo las de `ids`, en el orden de exportación */
  findAll(ids?: readonly string[]): Awaitable<Row[]>;
  count(): Awaitable<number>;
  /** Cuántas filas de la tabla borró (sin contar las cascadas) */
  deleteById(id: string): Awaitable<number>;
  deleteByIds(ids: readonly string[]): Awaitable<number>;
  deleteAll(): Awaitable<number>;
}

/** Vista de lectura de un módulo: filtrable, ordenable y paginable */
export interface ViewPort<VRow, F extends string, S extends string> {
  findById(id: string): Awaitable<VRow | null>;
  /** Una página y el total; `params` son los extra que use la vista (p. ej. la fecha de hoy) */
  page(query: ListQuery<F, S>, params?: Bindings): Awaitable<{ rows: VRow[]; total: number }>;
}

/** Tabla y vista de un módulo con listado */
export interface CrudDaoPort<Row extends { id: string }, VRow, F extends string, S extends string> {
  readonly table: TablePort<Row>;
  readonly view: ViewPort<VRow, F, S>;
}
