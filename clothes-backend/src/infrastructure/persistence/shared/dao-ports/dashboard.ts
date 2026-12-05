import type { PaymentMethod, SaleState } from '@/domain/catalog/states';
import type { BucketUnit } from '@/domain/dashboard/dashboard';
import type { CurrencyCode } from '@/domain/shared/money';
import type { Awaitable } from '../statement-runner';
import type { AccountRow } from './sale';

/** Límites de la ventana en ISO UTC, comparables como texto con `created_at` */
// `type` y no `interface`: bun:sqlite exige una firma de índice
export type WindowParams = {
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  todayStart: string;
  weekAgo: string;
  monthAgo: string;
};

/** Ventana y moneda de las cifras de ventas. Cada motor arma con `unit` su patrón de cubeta. */
export type SalesParams = WindowParams & {
  currency: CurrencyCode;
  unit: BucketUnit;
};

export interface SalesTotalsRow {
  revenue: number;
  previous_revenue: number;
  count: number;
  today_revenue: number;
  week_revenue: number;
  month_revenue: number;
}

export interface TrendRow {
  bucket: string;
  revenue: number;
  count: number;
}

export interface TopProductRow {
  id: string;
  name: string;
  category: string | null;
  quantity: number;
  revenue: number;
}

export interface CodeRevenueRow<C extends string | null> {
  code: C;
  revenue: number;
}

export interface CodeCountRow<C extends string> {
  code: C;
  count: number;
}

export interface CustomerTotalsRow {
  total: number;
  new_in_range: number;
  with_open_account: number;
  with_events: number;
}

export interface AgeRow {
  age: number;
  count: number;
}

export interface BirthdayRow {
  id: string;
  first_name: string;
  last_name: string;
  birthdate: string;
  age: number;
}

export interface ProductTotalsRow {
  total: number;
  stock_units: number;
  inventory_value: number;
  out_of_stock: number;
}

export interface CategoryCountRow {
  label: string | null;
  count: number;
}

export interface LowStockRow {
  id: string;
  name: string;
  stock: number;
  category: string | null;
}

export interface AccountTotalsRow {
  payments: number;
  payments_count: number;
  products_in_account: number;
  products_sold: number;
}

export interface ValidityRow {
  active: number;
  expired: number;
  upcoming: number;
}

export interface UpcomingRow {
  id: string;
  name: string;
  valid_from: string | null;
  valid_to: string | null;
}

export interface PromoExtrasRow {
  products_covered: number;
  avg_percentage: number | null;
  avg_fixed: number | null;
}

export interface EventLinksRow {
  customers: number;
  products: number;
}

export interface TopSupplierRow {
  id: string;
  name: string;
  orders_count: number;
}

export interface SupplyTotalsRow {
  total_suppliers: number;
  total_supplies: number;
  low_stock: number;
}

/** Tablas con columna `state` que el panel cuenta */
export type StateTable = 'products' | 'accounts' | 'supplies';

/** Tablas con vigencia (`valid_from`, `valid_to`) */
export type ValidityTable = 'promos' | 'events';

/**
 * Agregaciones del panel de control. Solo lectura. Los dos motores deben dar
 * las mismas filas, en el mismo orden y con los mismos desempates.
 */
export interface DashboardDaoPort {
  salesTotals(params: SalesParams): Awaitable<SalesTotalsRow>;
  /** Por cubeta en hora del negocio (`BUSINESS_UTC_OFFSET_MINUTES`); sin orden */
  trend(params: SalesParams): Awaitable<TrendRow[]>;
  /** Por unidades vendidas; desempata por ingreso y nombre */
  topProducts(params: SalesParams, limit: number): Awaitable<TopProductRow[]>;
  /** `code` `null`: ventas sin método (solo fiado o separado) */
  salesByMethod(params: SalesParams): Awaitable<CodeRevenueRow<PaymentMethod | null>[]>;
  salesByState(params: SalesParams): Awaitable<CodeCountRow<SaleState>[]>;
  customerTotals(start: string, end: string): Awaitable<CustomerTotalsRow>;
  /** Edad cumplida a `today` de cada cliente con fecha de nacimiento, agrupada; sin orden */
  ages(today: string): Awaitable<AgeRow[]>;
  /** Los que cumplen años en el mes de `today`, por día */
  birthdays(today: string, limit: number): Awaitable<BirthdayRow[]>;
  productTotals(currency: CurrencyCode): Awaitable<ProductTotalsRow>;
  productsByCategory(): Awaitable<CategoryCountRow[]>;
  /** Conteo por `state` de una tabla con estado */
  byState<C extends string>(table: StateTable): Awaitable<CodeCountRow<C>[]>;
  lowStock(threshold: number, limit: number): Awaitable<LowStockRow[]>;
  accountTotals(currency: CurrencyCode, start: string, end: string): Awaitable<AccountTotalsRow>;
  validity(table: ValidityTable, today: string): Awaitable<ValidityRow>;
  /** Las que no han terminado; sin inicio cuentan como si arrancaran hoy */
  upcoming(table: ValidityTable, today: string, limit: number): Awaitable<UpcomingRow[]>;
  /** Cobertura y descuentos promedio de las promociones vigentes */
  promoExtras(today: string): Awaitable<PromoExtrasRow>;
  /** Clientes y productos distintos en algún evento */
  eventLinks(): Awaitable<EventLinksRow>;
  /** Por pedidos de todos sus insumos; desempata por nombre */
  topSuppliers(limit: number): Awaitable<TopSupplierRow[]>;
  supplyTotals(threshold: number): Awaitable<SupplyTotalsRow>;
  openAccounts(currency: CurrencyCode): Awaitable<AccountRow[]>;
}
