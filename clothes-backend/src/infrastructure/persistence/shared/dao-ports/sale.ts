import type { AccountState, DetailState, PaymentMethod, SaleState } from '@/domain/catalog/states';
import type { SALE_LIST } from '@/domain/sale/sale';
import type { CurrencyCode } from '@/domain/shared/money';
import type { Awaitable } from '../statement-runner';
import type { CrudDaoPort, TablePort } from './table';

export interface SaleRow {
  id: string;
  customer_id: string;
  method: PaymentMethod | null;
  state: SaleState;
  adjustment_minor: number;
  currency: CurrencyCode;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface SaleViewRow extends SaleRow {
  customer_first_name: string;
  customer_last_name: string;
  total_minor: number;
  paid_minor: number;
  products_count: number;
  payments_count: number;
}

export interface DetailRow {
  id: string;
  product_id: string;
  sale_id: string | null;
  account_id: string | null;
  quantity: number;
  paid_quantity: number;
  state: DetailState;
  list_price_minor: number;
  unit_price_minor: number;
  currency: CurrencyCode;
  promo_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DetailViewRow extends DetailRow {
  product_name: string;
}

export interface PaymentRow {
  id: string;
  account_id: string;
  sale_id: string | null;
  method: PaymentMethod;
  amount_minor: number;
  currency: CurrencyCode;
  created_at: string;
  updated_at: string;
}

export const SALE_COLUMNS = [
  'id',
  'customer_id',
  'method',
  'state',
  'adjustment_minor',
  'currency',
  'description',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof SaleRow)[];

export const DETAIL_COLUMNS = [
  'id',
  'product_id',
  'sale_id',
  'account_id',
  'quantity',
  'paid_quantity',
  'state',
  'list_price_minor',
  'unit_price_minor',
  'currency',
  'promo_id',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof DetailRow)[];

export const PAYMENT_COLUMNS = [
  'id',
  'account_id',
  'sale_id',
  'method',
  'amount_minor',
  'currency',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof PaymentRow)[];

export type SaleSearch = (typeof SALE_LIST.searchable)[number];
export type SaleSort = (typeof SALE_LIST.sortable)[number];

/** Por qué columna se filtran los detalles */
export type DetailFilter = 'id' | 'sale' | 'account';

/** Por qué columna se filtran los abonos */
export type PaymentFilter = 'sale' | 'account';

/** `sales`, `product_details` y `account_payments` */
export interface SaleDaoPort extends CrudDaoPort<SaleRow, SaleViewRow, SaleSearch, SaleSort> {
  readonly detailTable: TablePort<DetailRow>;
  readonly paymentTable: TablePort<PaymentRow>;
  /** Ventas del cliente en la vista, de la más reciente a la más antigua */
  salesOfCustomer(customerId: string): Awaitable<SaleViewRow[]>;
  /** Detalles con el nombre del producto, del más viejo al más nuevo */
  details(by: DetailFilter, id: string): Awaitable<DetailViewRow[]>;
  /** Abonos de una compra o de una cuenta, del más viejo al más nuevo */
  payments(by: PaymentFilter, id: string): Awaitable<PaymentRow[]>;
}

export interface AccountRow {
  id: string;
  customer_id: string;
  state: AccountState;
  currency: CurrencyCode;
}

export type LedgerSaleRow = Pick<SaleRow, 'id' | 'state' | 'adjustment_minor' | 'currency' | 'created_at'>;

/** Lo que lee y escribe el libro de cuentas */
export interface LedgerDaoPort {
  account(id: string): Awaitable<AccountRow | null>;
  accountOfCustomer(customerId: string): Awaitable<AccountRow | null>;
  sales(customerId: string): Awaitable<LedgerSaleRow[]>;
  /** Los de las ventas del cliente y los cargados directo a su cuenta */
  details(accountId: string, customerId: string): Awaitable<DetailRow[]>;
  payments(accountId: string): Awaitable<PaymentRow[]>;
  setPaidQuantity(id: string, paidQuantity: number, now: string): Awaitable<void>;
  setSaleState(id: string, state: SaleState, now: string): Awaitable<void>;
  setAccountState(id: string, state: AccountState, now: string): Awaitable<void>;
}
