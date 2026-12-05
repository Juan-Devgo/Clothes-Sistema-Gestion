import { queryOptions } from '@tanstack/react-query';
import { fullName } from '@/features/customers/api';
import { toMajor } from '@/features/products/api';
import { catalogQuery, type CatalogEntry } from '@/lib/api/catalog';
import { api } from '@/lib/api/client';
import { dataOf, resourceApi } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';
import type { ExcelSpec } from '@/lib/excel';
import { formatDate, type CurrencyCode } from '@/lib/format';

/** Estado efectivo de la venta (lo calcula el libro de la cuenta) */
export type SaleState = 'PAID' | 'CREDIT' | 'SEPARATE' | 'COMBINED';
/** Cómo se llevó cada producto; la venta es `COMBINED` si hay varios */
export type DetailState = Exclude<SaleState, 'COMBINED'>;

export const SALE_STATE_COLORS: Record<string, string> = {
  PAID: 'bg-green-100 text-green-800',
  CREDIT: 'bg-red-100 text-red-800',
  SEPARATE: 'bg-yellow-100 text-yellow-800',
  COMBINED: 'bg-purple-100 text-purple-800',
};

/** Tono de cada método, cercano al de su marca; sin método (o uno nuevo), gris */
export const PAYMENT_METHOD_COLORS = {
  CASH: 'bg-emerald-100 text-emerald-800',
  ADDI: 'bg-sky-100 text-sky-800',
  DAVIPLATA: 'bg-rose-100 text-rose-800',
  NEQUI: 'bg-fuchsia-100 text-fuchsia-800',
  SISTECREDITO: 'bg-orange-100 text-orange-800',
} satisfies Record<string, string>;

/** Lo fiado se debe: va a la cuenta del cliente y admite pago inicial */
export const isOwed = (state: string) => state === 'CREDIT' || state === 'SEPARATE';

/** El método solo hace falta si algo se pagó de contado (la misma regla del backend) */
export const needsMethod = (states: readonly string[]) => states.includes('PAID');

/** Venta sin método, como cualquier valor de catálogo ausente */
export const NO_METHOD = '-';

export interface Sale {
  id: string;
  customerId: string;
  customer: { id: string; firstName: string; lastName: string };
  /** `null`: nada se pagó de contado (solo fiado o separado) */
  method: string | null;
  state: SaleState;
  /** Negativo descuenta, positivo incrementa */
  adjustmentMinor: number;
  currency: CurrencyCode;
  description: string;
  /** Productos más el ajuste */
  totalMinor: number;
  paidMinor: number;
  productsCount: number;
  paymentsCount: number;
  createdAt: string;
  updatedAt: string;
  /** Solo al crear: lo fiado se sumó a la compra abierta `intoSaleId` */
  merged?: { intoSaleId: string; count: number } | null;
}

export interface SaleDetail {
  id: string;
  productId: string;
  productName: string;
  saleId: string | null;
  accountId: string | null;
  quantity: number;
  paidQuantity: number;
  state: DetailState;
  listPriceMinor: number;
  /** Fijado al vender, con la promoción de ese día */
  unitPriceMinor: number;
  currency: CurrencyCode;
  promoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  accountId: string;
  saleId: string | null;
  method: string;
  amountMinor: number;
  currency: CurrencyCode;
  createdAt: string;
  updatedAt: string;
}

/** Lo que el libro dice de la compra; en cero si no fio nada */
export interface SaleLedger {
  charge: number;
  settled: number;
  pending: number;
  paid: number;
  available: number;
  balance: number;
  overpaid: number;
  adjustment: number;
}

export interface SaleView extends Sale {
  details: SaleDetail[];
  payments: Payment[];
  ledger: SaleLedger;
}

export interface SaleItemInput {
  /** Detalle que ya estaba (al editar) */
  id?: string;
  productId: string;
  quantity: number;
  state: DetailState;
}

/** Crear manda cliente y pago inicial; editar, solo lo demás */
export interface SaleInput {
  customerId?: string;
  /** `null` deja la venta sin método (solo si nada se pagó de contado) */
  method: string | null;
  description: string;
  adjustmentMinor?: number;
  items: SaleItemInput[];
  firstPayment?: { amountMinor: number; method: string } | null;
}

interface CreatedResponse extends DataResponse<Sale> {
  mergedIntoSaleId: string | null;
  mergedCount: number;
}

const base = resourceApi<Sale, SaleInput>('/sales');
const one = (id: string) => `/sales/${encodeURIComponent(id)}`;

export const salesApi = {
  ...base,
  create: async (body: SaleInput): Promise<Sale> => {
    const { data, mergedIntoSaleId, mergedCount } = await api.post<CreatedResponse>('/sales', body);
    return { ...data, merged: mergedIntoSaleId ? { intoSaleId: mergedIntoSaleId, count: mergedCount } : null };
  },
  appendNote: (id: string, description: string) =>
    api.post<DataResponse<SaleView>>(`${one(id)}/notes`, { description }).then(dataOf),
};

/** La venta con sus detalles, abonos y saldo */
export const saleViewQuery = (id: string) =>
  queryOptions({
    queryKey: [...salesApi.key, 'view', id],
    queryFn: ({ signal }) => api.get<DataResponse<SaleView>>(one(id), { signal }).then(dataOf),
  });

export const paymentMethodsQuery = catalogQuery('/sales/methods');
export const saleStatesQuery = catalogQuery('/sales/states');

export const labelOf = (entries: readonly CatalogEntry[] | undefined, code: string) =>
  entries?.find((entry) => entry.code === code)?.label ?? code;

/** Etiqueta del método de una venta, que puede no tenerlo */
export const methodLabel = (methods: readonly CatalogEntry[] | undefined, code: string | null) =>
  code === null ? NO_METHOD : labelOf(methods, code);

/** Aviso al crear, como la app anterior cuando lo fiado se suma a la compra abierta */
export function createdMessage(sale: Sale): string {
  if (!sale.merged) return '¡Venta creada exitosamente!';
  const products = `${sale.merged.count} producto(s) fiado(s) se agregaron a la compra abierta`;
  return sale.id === sale.merged.intoSaleId ? `${products} del ${formatDate(sale.createdAt)}.` : `Venta creada. ${products}.`;
}

/** `COP $100.000 - Ana Pérez`, como el borrado de la app anterior */
export const saleName = (sale: Sale, money: (minor: number) => string) => `${money(sale.totalMinor)} - ${fullName(sale.customer)}`;

/** Solo descarga: una venta no se carga desde Excel */
export function salesExcel(methods: readonly CatalogEntry[], states: readonly CatalogEntry[]): ExcelSpec<Sale> {
  return {
    entity: 'Venta',
    plural: 'ventas',
    columns: [
      { header: 'Fecha', key: 'createdAt', value: (sale) => formatDate(sale.createdAt) },
      { header: 'Cliente', key: 'customer', value: (sale) => fullName(sale.customer), width: 28 },
      { header: 'Monto', key: 'totalMinor', value: (sale) => toMajor(sale.totalMinor) },
      { header: 'Abonado', key: 'paidMinor', value: (sale) => toMajor(sale.paidMinor) },
      { header: 'Método', key: 'method', value: (sale) => methodLabel(methods, sale.method) },
      { header: 'Estado', key: 'state', value: (sale) => labelOf(states, sale.state) },
      { header: 'Productos', key: 'productsCount' },
      { header: 'Descripción', key: 'description', width: 40 },
    ],
  };
}
