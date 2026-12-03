import type { Awaitable } from '../statement-runner';

/** Fila de `locations`, tal cual está en la base */
export interface LocationRow {
  id: string;
  name: string;
  label: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export const LOCATION_COLUMNS = [
  'id',
  'name',
  'label',
  'description',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof LocationRow)[];

/** `locations` */
export interface LocationDaoPort {
  insert(row: LocationRow): Awaitable<void>;
  update(row: LocationRow): Awaitable<void>;
  exists(id: string): Awaitable<boolean>;
  findById(id: string): Awaitable<LocationRow | null>;
  /** Por etiqueta */
  findAll(): Awaitable<LocationRow[]>;
  /** Devuelve cuántas filas borró */
  deleteById(id: string): Awaitable<number>;
}
