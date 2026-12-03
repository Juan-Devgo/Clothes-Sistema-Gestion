import type { SupplyState } from '@/domain/catalog/states';
import type { SUPPLIER_LIST } from '@/domain/supplier/supplier';
import type { SUPPLY_LIST } from '@/domain/supply/supply';
import type { Awaitable } from '../statement-runner';
import type { CrudDaoPort, TablePort } from './table';

/** Fila de `suppliers`, tal cual está en la base */
export interface SupplierRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  offered_products: string;
  location_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplierViewRow extends SupplierRow {
  location_name: string | null;
  location_label: string | null;
  orders_count: number;
}

export const SUPPLIER_COLUMNS = [
  'id',
  'name',
  'phone',
  'email',
  'offered_products',
  'location_id',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof SupplierRow)[];

export type SupplierSearch = (typeof SUPPLIER_LIST.searchable)[number];
export type SupplierSort = (typeof SUPPLIER_LIST.sortable)[number];

export interface SupplierDaoPort extends CrudDaoPort<SupplierRow, SupplierViewRow, SupplierSearch, SupplierSort> {
  /** `id` y `name` de todos, por nombre sin mayúsculas */
  options(): Awaitable<{ id: string; name: string }[]>;
}

export interface SupplyRow {
  id: string;
  name: string;
  stock: number;
  state: SupplyState;
  supplier_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplyViewRow extends SupplyRow {
  supplier_name: string | null;
  orders_count: number;
}

export const SUPPLY_COLUMNS = [
  'id',
  'name',
  'stock',
  'state',
  'supplier_id',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof SupplyRow)[];

export type SupplySearch = (typeof SUPPLY_LIST.searchable)[number];
export type SupplySort = (typeof SUPPLY_LIST.sortable)[number];

export type SupplyDaoPort = CrudDaoPort<SupplyRow, SupplyViewRow, SupplySearch, SupplySort>;

export interface OrderRow {
  id: string;
  supply_id: string;
  quantity: number;
  created_at: string;
  updated_at: string;
}

export const ORDER_COLUMNS = [
  'id',
  'supply_id',
  'quantity',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof OrderRow)[];

export interface OrderDaoPort {
  readonly table: TablePort<OrderRow>;
  /** Del más reciente al más antiguo */
  findBySupply(supplyId: string): Awaitable<OrderRow[]>;
}
