import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { stripSearchParams } from '@tanstack/react-router';
import * as z from 'zod';
import { api } from '@/lib/api/client';
import { dataOf } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';
import { formatDayMonth, type CurrencyCode } from '@/lib/format';

/** Mismos rangos y nombres que la app anterior (`DASHBOARD_RANGE_LABELS`) */
export const DASHBOARD_RANGES = {
  today: 'Hoy',
  week: 'Última semana',
  month: 'Último mes',
  semester: 'Último semestre',
  year: 'Último año',
} as const;

export type DashboardRange = keyof typeof DASHBOARD_RANGES;

const RANGE_CODES = Object.keys(DASHBOARD_RANGES) as [DashboardRange, ...DashboardRange[]];

/** Parámetros del panel en la URL; uno inválido vuelve al valor por defecto */
const dashboardSearchSchema = z.object({
  range: z.enum(RANGE_CODES).default('month').catch('month'),
  /** Solo COP habilitado por ahora; USD se conserva en el backend, desactivado */
  currency: z.enum(['COP']).default('COP').catch('COP'),
  stockLow: z.coerce.number().int().min(0).default(5).catch(5),
});

export type DashboardSearch = z.output<typeof dashboardSearchSchema>;

const DEFAULT_DASHBOARD_SEARCH: DashboardSearch = dashboardSearchSchema.parse({});

export const dashboardSearchRoute = {
  validateSearch: dashboardSearchSchema,
  search: { middlewares: [stripSearchParams<DashboardSearch>(DEFAULT_DASHBOARD_SEARCH)] },
};

interface Labeled {
  code: string;
  label: string;
  count: number;
}

export interface NamedCount {
  label: string;
  count: number;
}

export interface TrendPoint {
  /** `HH:00` (hoy), `YYYY-MM-DD` (semana y mes) o `YYYY-MM` (semestre y año) */
  bucket: string;
  revenueMinor: number;
  count: number;
}

export interface UpcomingItem {
  id: string;
  name: string;
  validFrom: string | null;
  validTo: string | null;
}

interface StockItem {
  id: string;
  name: string;
  stock: number;
  category: string | null;
}

/** `GET /dashboard`: cifras agregadas del rango; montos en unidades mínimas */
export interface DashboardData {
  params: { range: DashboardRange; currency: CurrencyCode; stockLowThreshold: number };
  availableCurrencies: CurrencyCode[];
  kpis: {
    revenueMinor: { current: number; previous: number };
    pendingBalanceMinor: number;
    activeCustomers: number;
    stockUnits: number;
    activePromos: number;
    activeEvents: number;
  };
  sales: {
    trend: TrendPoint[];
    topProducts: { id: string; name: string; quantity: number; revenueMinor: number; category: string | null }[];
    /** `code` `null`: ventas sin método (solo fiado o separado) */
    byMethod: { code: string | null; label: string; revenueMinor: number }[];
    byState: Labeled[];
    todayRevenueMinor: number;
    weekRevenueMinor: number;
    monthRevenueMinor: number;
    avgTicketMinor: number;
    totalCount: number;
  };
  customers: {
    total: number;
    newInRange: number;
    withOpenAccount: number;
    withEvents: number;
    ageDistribution: NamedCount[];
    upcomingBirthdays: { id: string; fullName: string; birthdate: string; age: number }[];
  };
  products: {
    total: number;
    inventoryValueMinor: number;
    byCategory: { label: string | null; count: number }[];
    byState: Labeled[];
    outOfStockCount: number;
    lowStock: StockItem[];
  };
  accounts: {
    totalDebtMinor: number;
    paymentsInRangeMinor: number;
    paymentsCount: number;
    productsInAccount: number;
    productsSold: number;
    byState: Labeled[];
  };
  promos: {
    active: number;
    expired: number;
    upcoming: number;
    productsCovered: number;
    avgDiscountPercentage: number;
    avgDiscountFixedMinor: number;
    upcomingList: UpcomingItem[];
  };
  events: { active: number; upcoming: number; customersInvited: number; productsLinked: number; upcomingList: UpcomingItem[] };
  suppliers: {
    total: number;
    topByOrders: { id: string; name: string; ordersCount: number }[];
    suppliesByState: Labeled[];
    lowStockSupplies: number;
    totalSupplies: number;
  };
}

export const dashboardKey = ['dashboard'] as const;

/**
 * El panel cuesta muchas consultas en el backend: no se pide solo (ni al montar,
 * ni al cambiar los filtros, ni al invalidar). Se calcula con `refetch()` desde
 * el botón; lo que ya esté en caché para esos filtros se muestra sin pedir nada.
 */
export const dashboardQuery = ({ range, currency, stockLow }: DashboardSearch) =>
  queryOptions({
    queryKey: [...dashboardKey, { range, currency, stockLow }],
    queryFn: () => api.get<DataResponse<DashboardData>>('/dashboard', { query: { range, currency, stockLow } }).then(dataOf),
    enabled: false,
    // Al cambiar los filtros se quedan las cifras anteriores hasta que se vuelva a calcular
    placeholderData: keepPreviousData,
  });

const MONTH_BUCKET = /^\d{4}-\d{2}$/;

/** Etiqueta de una cubeta de la tendencia: `14:00`, `30 nov` o `nov 2026` */
export function bucketLabel(bucket: string): string {
  if (MONTH_BUCKET.test(bucket)) {
    return new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${bucket}-01`))
      .replace('.', '');
  }
  return bucket.includes(':') ? bucket : formatDayMonth(bucket);
}

/** `+50,0 %` frente al periodo anterior; `null` si antes no hubo nada con qué comparar */
export function revenueDelta(current: number, previous: number): { text: string; trend: 'up' | 'down' | 'flat' } | null {
  if (previous === 0) return current === 0 ? { text: '0,0 %', trend: 'flat' } : null;
  const delta = ((current - previous) / Math.abs(previous)) * 100;
  const sign = delta > 0 ? '+' : '';
  const direction = delta > 0 ? 'up' : 'down';
  return { text: `${sign}${delta.toFixed(1).replace('.', ',')} %`, trend: delta === 0 ? 'flat' : direction };
}
