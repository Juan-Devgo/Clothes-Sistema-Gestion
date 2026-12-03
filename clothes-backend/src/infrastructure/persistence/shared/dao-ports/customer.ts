import type { AccountState } from '@/domain/catalog/states';
import type { CUSTOMER_LIST } from '@/domain/customer/customer';
import type { EVENT_LIST } from '@/domain/event/event';
import type { Awaitable } from '../statement-runner';
import type { CrudDaoPort } from './table';

export interface CustomerRow {
  id: string;
  first_name: string;
  last_name: string;
  phone: string;
  email: string | null;
  birthdate: string | null;
  tastes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerViewRow extends CustomerRow {
  account_id: string | null;
  account_state: AccountState | null;
}

export const CUSTOMER_COLUMNS = [
  'id',
  'first_name',
  'last_name',
  'phone',
  'email',
  'birthdate',
  'tastes',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof CustomerRow)[];

export type CustomerSearch = (typeof CUSTOMER_LIST.searchable)[number];
export type CustomerSort = (typeof CUSTOMER_LIST.sortable)[number];

/** El orden por cumpleaños usa el parámetro `todayMd` (el `MM-DD` de hoy) */
export type CustomerDaoPort = CrudDaoPort<CustomerRow, CustomerViewRow, CustomerSearch, CustomerSort>;

export interface NewAccountRow {
  id: string;
  customer_id: string;
  created_at: string;
}

/** `accounts` */
export interface AccountDaoPort {
  /** Estado `FREE` y moneda `COP` salen de los valores por defecto de la tabla */
  insert(row: NewAccountRow): Awaitable<void>;
}

export interface EventRow {
  id: string;
  name: string;
  description: string;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventViewRow extends EventRow {
  customers_count: number;
  products_count: number;
}

export const EVENT_COLUMNS = [
  'id',
  'name',
  'description',
  'valid_from',
  'valid_to',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof EventRow)[];

export type EventSearch = (typeof EVENT_LIST.searchable)[number];
export type EventSort = (typeof EVENT_LIST.sortable)[number];

/** `events` y sus vínculos con clientes */
export interface EventDaoPort extends CrudDaoPort<EventRow, EventViewRow, EventSearch, EventSort> {
  /** Devuelve cuántos vínculos nuevos se crearon; los repetidos se ignoran */
  linkCustomer(customerId: string, eventIds: readonly string[]): Awaitable<number>;
  unlinkCustomer(customerId: string, eventId: string): Awaitable<number>;
  /** Eventos del cliente: los de vigencia más reciente primero */
  findByCustomer(customerId: string): Awaitable<EventViewRow[]>;
}
