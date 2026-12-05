import * as z from 'zod';
import {
  ACCOUNT_STATES,
  PAYMENT_METHODS,
  PRODUCT_STATES,
  SALE_STATES,
  SUPPLY_STATES,
  type AccountState,
  type PaymentMethod,
  type ProductState,
  type SaleState,
  type SupplyState,
} from '@/domain/catalog/states';
import { BUSINESS_UTC_OFFSET_MINUTES, toDayKey, type DayKey } from '@/domain/shared/dates';
import { ENABLED_CURRENCIES, currencyInput, type CurrencyCode, type Minor } from '@/domain/shared/money';
import { parseOrThrow } from '@/domain/shared/validation';

/**
 * Panel de control
 *
 * Portado de `getDashboardDataAction` (`clothes/actions/dashboard.ts`). La app
 * anterior traía todas las colecciones de Strapi y sumaba en memoria; aquí la
 * base entrega las cifras ya agregadas (`DashboardFigures`) y este módulo solo
 * calcula la ventana de fechas, completa las cubetas y pone las etiquetas.
 *
 * Las fechas se evalúan en la hora de Colombia, no en la del servidor.
 */

// ─── Parámetros ───────────────────────────────────────────────────────────────

export const DASHBOARD_RANGES = ['today', 'week', 'month', 'semester', 'year'] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const DEFAULT_RANGE: DashboardRange = 'month';
export const DEFAULT_STOCK_LOW_THRESHOLD = 5;

/** Etiqueta de las ventas sin método (solo fiado o separado) */
export const NO_METHOD_LABEL = 'Sin método';

const THRESHOLD_MESSAGE = 'El umbral de stock debe ser un entero mayor o igual a 0.';

const paramsSchema = z.object({
  range: z.enum(DASHBOARD_RANGES, 'Rango no válido.').default(DEFAULT_RANGE),
  currency: currencyInput(),
  // Llega del query string: `''` o ausente toma el valor por defecto
  stockLow: z
    .union([z.string(), z.number()], THRESHOLD_MESSAGE)
    .optional()
    .transform((value) => (value === undefined || value === '' ? DEFAULT_STOCK_LOW_THRESHOLD : Number(value)))
    .pipe(z.number(THRESHOLD_MESSAGE).int(THRESHOLD_MESSAGE).min(0, THRESHOLD_MESSAGE)),
});

export interface DashboardParamsInput {
  range?: string;
  currency?: string;
  stockLow?: string | number;
}

export interface DashboardParams {
  range: DashboardRange;
  currency: CurrencyCode;
  stockLowThreshold: number;
}

export function parseDashboardParams(input: DashboardParamsInput): DashboardParams {
  const { range, currency, stockLow } = parseOrThrow(paramsSchema, input);
  return { range, currency, stockLowThreshold: stockLow };
}

// ─── Ventana de fechas ────────────────────────────────────────────────────────

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** El instante leído como hora de Colombia: sus campos UTC son la hora local */
function toLocal(date: Date): Date {
  return new Date(date.getTime() + BUSINESS_UTC_OFFSET_MINUTES * MINUTE_MS);
}

function fromLocal(local: Date): Date {
  return new Date(local.getTime() - BUSINESS_UTC_OFFSET_MINUTES * MINUTE_MS);
}

export interface DashboardWindow {
  start: Date;
  end: Date;
  /** La misma ventana corrida hacia atrás */
  prevStart: Date;
  prevEnd: Date;
  /** Para las cifras rápidas, que no dependen del rango */
  todayStart: Date;
  weekAgo: Date;
  monthAgo: Date;
  /** Día de negocio de `end`: contra él se miden vigencias y edades */
  today: DayKey;
}

function startOfLocalDay(now: Date): Date {
  const local = toLocal(now);
  local.setUTCHours(0, 0, 0, 0);
  return fromLocal(local);
}

export function dashboardWindow(range: DashboardRange, now: Date): DashboardWindow {
  const local = toLocal(now);
  switch (range) {
    case 'today':
      local.setUTCHours(0, 0, 0, 0);
      break;
    case 'week':
      local.setUTCDate(local.getUTCDate() - 7);
      break;
    case 'month':
      local.setUTCDate(local.getUTCDate() - 30);
      break;
    case 'semester':
      local.setUTCMonth(local.getUTCMonth() - 6);
      break;
    case 'year':
      local.setUTCFullYear(local.getUTCFullYear() - 1);
      break;
  }
  const start = fromLocal(local);

  // Para "hoy" se corre un día completo (ayer hasta esta misma hora), no las
  // pocas horas que van del día: si no, a las 9 a.m. se compararía contra la madrugada.
  const shift = range === 'today' ? DAY_MS : now.getTime() - start.getTime();

  return {
    start,
    end: new Date(now),
    prevStart: new Date(start.getTime() - shift),
    prevEnd: new Date(now.getTime() - shift),
    todayStart: startOfLocalDay(now),
    weekAgo: new Date(now.getTime() - 7 * DAY_MS),
    monthAgo: new Date(now.getTime() - 30 * DAY_MS),
    today: toDayKey(now),
  };
}

// ─── Cubetas de la tendencia ──────────────────────────────────────────────────

/** `hour` → `HH:00`; `day` → `YYYY-MM-DD`; `month` → `YYYY-MM` (hora local) */
export type BucketUnit = 'hour' | 'day' | 'month';

export function bucketUnit(range: DashboardRange): BucketUnit {
  if (range === 'today') return 'hour';
  return range === 'semester' || range === 'year' ? 'month' : 'day';
}

const pad = (value: number) => String(value).padStart(2, '0');

function bucketKey(local: Date, unit: BucketUnit): string {
  if (unit === 'hour') return `${pad(local.getUTCHours())}:00`;
  const month = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}`;
  return unit === 'month' ? month : `${month}-${pad(local.getUTCDate())}`;
}

/** Todas las cubetas de la ventana, vacías o no, de la más vieja a la más nueva */
export function trendBuckets(window: Pick<DashboardWindow, 'start' | 'end'>, unit: BucketUnit): string[] {
  const cursor = toLocal(window.start);
  const end = toLocal(window.end);
  if (unit === 'hour') cursor.setUTCMinutes(0, 0, 0);
  else cursor.setUTCHours(0, 0, 0, 0);
  if (unit === 'month') cursor.setUTCDate(1);

  const buckets: string[] = [];
  while (cursor <= end) {
    buckets.push(bucketKey(cursor, unit));
    if (unit === 'hour') cursor.setUTCHours(cursor.getUTCHours() + 1);
    else if (unit === 'month') cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return buckets;
}

// ─── Lo que entrega la base ───────────────────────────────────────────────────

export interface CodeCount<C extends string> {
  code: C;
  count: number;
}

export interface TopProduct {
  id: string;
  name: string;
  quantity: number;
  revenueMinor: Minor;
  category: string | null;
}

export interface UpcomingItem {
  id: string;
  name: string;
  validFrom: DayKey | null;
  validTo: DayKey | null;
}

export interface ValidityCounts {
  active: number;
  expired: number;
  upcoming: number;
  /** Las que no han terminado, de la que arranca primero a la que arranca después (máx. 5) */
  upcomingList: UpcomingItem[];
}

export interface DashboardQuery {
  currency: CurrencyCode;
  window: DashboardWindow;
  unit: BucketUnit;
  stockLowThreshold: number;
}

/** Cifras agregadas por la base; los montos en unidades mínimas de `currency` */
export interface DashboardFigures {
  sales: {
    revenueMinor: Minor;
    previousRevenueMinor: Minor;
    count: number;
    todayRevenueMinor: Minor;
    weekRevenueMinor: Minor;
    monthRevenueMinor: Minor;
    /** Solo las cubetas con ventas */
    trend: { bucket: string; revenueMinor: Minor; count: number }[];
    topProducts: TopProduct[];
    byMethod: { code: PaymentMethod | null; revenueMinor: Minor }[];
    byState: CodeCount<SaleState>[];
  };
  customers: {
    total: number;
    newInRange: number;
    withOpenAccount: number;
    withEvents: number;
    /** Clientes por edad cumplida hoy */
    ages: { age: number; count: number }[];
    birthdays: { id: string; firstName: string; lastName: string; birthdate: DayKey; age: number }[];
  };
  products: {
    total: number;
    stockUnits: number;
    inventoryValueMinor: Minor;
    outOfStockCount: number;
    /** `label` nulo: sin categoría */
    byCategory: { label: string | null; count: number }[];
    byState: CodeCount<ProductState>[];
    lowStock: { id: string; name: string; stock: number; category: string | null }[];
  };
  accounts: {
    byState: CodeCount<AccountState>[];
    paymentsMinor: Minor;
    paymentsCount: number;
    productsInAccount: number;
    productsSold: number;
  };
  promos: ValidityCounts & {
    productsCovered: number;
    /** Promedios de las vigentes; `null` si no hay ninguna de ese tipo */
    avgPercentage: number | null;
    avgFixedMinor: number | null;
  };
  events: ValidityCounts & { customersInvited: number; productsLinked: number };
  suppliers: {
    total: number;
    topByOrders: { id: string; name: string; ordersCount: number }[];
    suppliesByState: CodeCount<SupplyState>[];
    lowStockSupplies: number;
    totalSupplies: number;
  };
}

// ─── Respuesta ────────────────────────────────────────────────────────────────

export interface Labeled<C extends string> extends CodeCount<C> {
  label: string;
}

export interface NamedCount {
  label: string;
  count: number;
}

export interface BirthdayCustomer {
  id: string;
  fullName: string;
  birthdate: DayKey;
  age: number;
}

export interface DashboardData {
  params: DashboardParams;
  availableCurrencies: CurrencyCode[];
  kpis: {
    revenueMinor: { current: Minor; previous: Minor };
    pendingBalanceMinor: Minor;
    activeCustomers: number;
    stockUnits: number;
    activePromos: number;
    activeEvents: number;
  };
  sales: {
    trend: { bucket: string; revenueMinor: Minor; count: number }[];
    topProducts: TopProduct[];
    /** `code` `null`: ventas sin método (solo fiado o separado) */
    byMethod: { code: PaymentMethod | null; label: string; revenueMinor: Minor }[];
    byState: Labeled<SaleState>[];
    todayRevenueMinor: Minor;
    weekRevenueMinor: Minor;
    monthRevenueMinor: Minor;
    avgTicketMinor: Minor;
    totalCount: number;
  };
  customers: {
    total: number;
    newInRange: number;
    withOpenAccount: number;
    withEvents: number;
    ageDistribution: NamedCount[];
    upcomingBirthdays: BirthdayCustomer[];
  };
  products: {
    total: number;
    inventoryValueMinor: Minor;
    byCategory: NamedCount[];
    byState: Labeled<ProductState>[];
    outOfStockCount: number;
    lowStock: { id: string; name: string; stock: number; category: string | null }[];
  };
  accounts: {
    totalDebtMinor: Minor;
    paymentsInRangeMinor: Minor;
    paymentsCount: number;
    productsInAccount: number;
    productsSold: number;
    byState: Labeled<AccountState>[];
  };
  promos: {
    active: number;
    expired: number;
    upcoming: number;
    productsCovered: number;
    avgDiscountPercentage: number;
    avgDiscountFixedMinor: Minor;
    upcomingList: UpcomingItem[];
  };
  events: {
    active: number;
    upcoming: number;
    customersInvited: number;
    productsLinked: number;
    upcomingList: UpcomingItem[];
  };
  suppliers: {
    total: number;
    topByOrders: { id: string; name: string; ordersCount: number }[];
    suppliesByState: Labeled<SupplyState>[];
    lowStockSupplies: number;
    totalSupplies: number;
  };
}

const AGE_BUCKETS = [
  { label: '<18', min: 0, max: 17 },
  { label: '18-25', min: 18, max: 25 },
  { label: '26-35', min: 26, max: 35 },
  { label: '36-50', min: 36, max: 50 },
  { label: '51+', min: 51, max: 200 },
] as const;

function ageDistribution(ages: DashboardFigures['customers']['ages']): NamedCount[] {
  return AGE_BUCKETS.map(({ label, min, max }) => ({
    label,
    count: ages.filter(({ age }) => age >= min && age <= max).reduce((total, { count }) => total + count, 0),
  }));
}

function labeled<C extends string>(
  rows: CodeCount<C>[],
  catalog: { entries: Record<C, { label: string }> },
): Labeled<C>[] {
  return rows.map(({ code, count }) => ({ code, label: catalog.entries[code].label, count }));
}

const roundTo2 = (value: number) => Math.round(value * 100) / 100;

/** Arma la respuesta del panel; `debtMinor` es la deuda vigente de las cuentas abiertas */
export function buildDashboard(
  params: DashboardParams,
  window: DashboardWindow,
  figures: DashboardFigures,
  debtMinor: Minor,
): DashboardData {
  const { sales, customers, products, accounts, promos, events, suppliers } = figures;
  const trend = new Map(sales.trend.map((point) => [point.bucket, point]));

  return {
    params,
    availableCurrencies: [...ENABLED_CURRENCIES],
    kpis: {
      revenueMinor: { current: sales.revenueMinor, previous: sales.previousRevenueMinor },
      pendingBalanceMinor: debtMinor,
      activeCustomers: customers.total,
      stockUnits: products.stockUnits,
      activePromos: promos.active,
      activeEvents: events.active,
    },
    sales: {
      trend: trendBuckets(window, bucketUnit(params.range)).map((bucket) => ({
        bucket,
        revenueMinor: trend.get(bucket)?.revenueMinor ?? 0,
        count: trend.get(bucket)?.count ?? 0,
      })),
      topProducts: sales.topProducts,
      byMethod: sales.byMethod.map(({ code, revenueMinor }) => ({
        code,
        label: code ? PAYMENT_METHODS.entries[code].label : NO_METHOD_LABEL,
        revenueMinor,
      })),
      byState: labeled(sales.byState, SALE_STATES),
      todayRevenueMinor: sales.todayRevenueMinor,
      weekRevenueMinor: sales.weekRevenueMinor,
      monthRevenueMinor: sales.monthRevenueMinor,
      avgTicketMinor: sales.count > 0 ? Math.round(sales.revenueMinor / sales.count) : 0,
      totalCount: sales.count,
    },
    customers: {
      total: customers.total,
      newInRange: customers.newInRange,
      withOpenAccount: customers.withOpenAccount,
      withEvents: customers.withEvents,
      ageDistribution: ageDistribution(customers.ages),
      upcomingBirthdays: customers.birthdays.map(({ id, firstName, lastName, birthdate, age }) => ({
        id,
        fullName: `${firstName} ${lastName}`.trim(),
        birthdate,
        age: Math.max(0, age),
      })),
    },
    products: {
      total: products.total,
      inventoryValueMinor: products.inventoryValueMinor,
      byCategory: products.byCategory.map(({ label, count }) => ({ label: label ?? 'Sin categoría', count })),
      byState: labeled(products.byState, PRODUCT_STATES),
      outOfStockCount: products.outOfStockCount,
      lowStock: products.lowStock,
    },
    accounts: {
      totalDebtMinor: debtMinor,
      paymentsInRangeMinor: accounts.paymentsMinor,
      paymentsCount: accounts.paymentsCount,
      productsInAccount: accounts.productsInAccount,
      productsSold: accounts.productsSold,
      byState: labeled(accounts.byState, ACCOUNT_STATES),
    },
    promos: {
      active: promos.active,
      expired: promos.expired,
      upcoming: promos.upcoming,
      productsCovered: promos.productsCovered,
      avgDiscountPercentage: roundTo2(promos.avgPercentage ?? 0),
      avgDiscountFixedMinor: Math.round(promos.avgFixedMinor ?? 0),
      upcomingList: promos.upcomingList,
    },
    events: {
      active: events.active,
      upcoming: events.upcoming,
      customersInvited: events.customersInvited,
      productsLinked: events.productsLinked,
      upcomingList: events.upcomingList,
    },
    suppliers: {
      total: suppliers.total,
      topByOrders: suppliers.topByOrders,
      suppliesByState: labeled(suppliers.suppliesByState, SUPPLY_STATES),
      lowStockSupplies: suppliers.lowStockSupplies,
      totalSupplies: suppliers.totalSupplies,
    },
  };
}
