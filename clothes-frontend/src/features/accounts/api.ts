import { queryOptions } from '@tanstack/react-query';
import type { Payment, Sale, SaleDetail, SaleItemInput } from '@/features/sales/api';
import { api } from '@/lib/api/client';
import { dataOf } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';
import { formatDate, type CurrencyCode } from '@/lib/format';

export type AccountState = 'FREE' | 'SEPARATE' | 'CREDIT' | 'COMBINED';

/** Mismos nombres y colores que la app anterior (`lib/enums-styles.ts`) */
export const ACCOUNT_STATES: Record<AccountState, { label: string; description: string }> = {
  FREE: { label: 'Libre', description: 'Cuenta que no debe nada.' },
  SEPARATE: { label: 'Separado', description: 'Cuenta que tiene sólo separados.' },
  CREDIT: { label: 'Crédito', description: 'Cuenta que sólo tiene créditos.' },
  COMBINED: { label: 'Combinado', description: 'Cuenta que tiene separados y créditos.' },
};

export const ACCOUNT_STATE_COLORS: Record<string, string> = {
  FREE: 'bg-green-100 text-green-800',
  SEPARATE: 'bg-yellow-100 text-yellow-800',
  CREDIT: 'bg-red-100 text-red-800',
  COMBINED: 'bg-purple-100 text-purple-800',
};

/** Saldo de una compra fiada o de los productos sueltos (`saleId: null`) */
export interface AccountBucket {
  id: string;
  saleId: string | null;
  date: string;
  charge: number;
  settled: number;
  pending: number;
  paid: number;
  available: number;
  balance: number;
  overpaid: number;
  adjustment: number;
}

/** La cuenta con su libro; montos en unidades mínimas */
export interface Account {
  id: string;
  customerId: string;
  state: AccountState;
  currency: CurrencyCode;
  balance: number;
  totalCharged: number;
  totalPaid: number;
  available: number;
  overpaid: number;
  buckets: AccountBucket[];
}

export const accountsKey = ['accounts'] as const;

/** Cuenta de un cliente: se invalida con `accountsKey` cuando cambian ventas o abonos */
export function customerAccountQuery(customerId: string) {
  return {
    queryKey: [...accountsKey, 'customer', customerId],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<DataResponse<Account>>(`/customers/${encodeURIComponent(customerId)}/account`, { signal }).then(dataOf),
  };
}

/** `Compra del 1 jul 2026`, o los cargos sin compra */
export const bucketLabel = (bucket: Pick<AccountBucket, 'saleId' | 'date'>) =>
  bucket.saleId ? `Compra del ${formatDate(bucket.date)}` : 'Productos sueltos';

export interface PaymentInput {
  amountMinor?: number;
  method: string;
  /** Compra que abona; `null` abona los productos sueltos */
  saleId?: string | null;
}

const accountPath = (accountId: string) => `/accounts/${encodeURIComponent(accountId)}`;

/** Abonos y productos fiados de una cuenta. Todo cambio invalida `accountsKey` */
/** Resumen de una compra para el cliente (`GET /accounts/:id/summaries`); fechas en ISO */
export interface AccountSummary {
  saleId: string | null;
  /** Saldo del libro: `debt` siempre cuadra con él */
  balance: number;
  customerName: string;
  /** `sale`: una compra; `loose`: los productos cargados directo a la cuenta */
  kind: 'sale' | 'loose';
  date: string | null;
  currency: CurrencyCode;
  products: { name: string; date: string; unitPrice: number; quantity: number; subtotal: number }[];
  productsTotal: number;
  /** Lo pagado de contado y los descuentos entran como pagos, para que la resta cuadre */
  payments: { date: string; amount: number }[];
  paymentsTotal: number;
  /** `productsTotal - paymentsTotal`; nunca negativa */
  debt: number;
}

export const accountApi = {
  /** Del más nuevo al más viejo */
  summariesQuery: (accountId: string) =>
    queryOptions({
      queryKey: [...accountsKey, accountId, 'summaries'],
      queryFn: ({ signal }) => api.get<DataResponse<AccountSummary[]>>(`${accountPath(accountId)}/summaries`, { signal }).then(dataOf),
    }),
  paymentsQuery: (accountId: string) =>
    queryOptions({
      queryKey: [...accountsKey, accountId, 'payments'],
      queryFn: ({ signal }) => api.get<DataResponse<Payment[]>>(`${accountPath(accountId)}/payments`, { signal }).then(dataOf),
    }),
  productsQuery: (accountId: string) =>
    queryOptions({
      queryKey: [...accountsKey, accountId, 'products'],
      queryFn: ({ signal }) => api.get<DataResponse<SaleDetail[]>>(`${accountPath(accountId)}/products`, { signal }).then(dataOf),
    }),
  /** Compras del cliente (pestaña Compras) */
  salesQuery: (customerId: string) =>
    queryOptions({
      queryKey: [...accountsKey, 'customer', customerId, 'sales'],
      queryFn: ({ signal }) =>
        api.get<DataResponse<Sale[]>>(`/customers/${encodeURIComponent(customerId)}/sales`, { signal }).then(dataOf),
    }),
  createPayment: (accountId: string, body: PaymentInput) =>
    api.post<DataResponse<Payment>>(`${accountPath(accountId)}/payments`, body).then(dataOf),
  updatePayment: (id: string, body: PaymentInput) =>
    api.patch<DataResponse<Payment>>(`/payments/${encodeURIComponent(id)}`, body).then(dataOf),
  removePayment: (id: string) => api.delete(`/payments/${encodeURIComponent(id)}`),
  addProducts: (accountId: string, body: { saleId: string; items: SaleItemInput[] }) =>
    api.post<DataResponse<SaleDetail[]>>(`${accountPath(accountId)}/products`, body).then(dataOf),
  setPaidUnits: (detailId: string, paidQuantity: number) =>
    api.put<DataResponse<SaleDetail>>(`/details/${encodeURIComponent(detailId)}/paid-units`, { paidQuantity }).then(dataOf),
  removeDetail: (detailId: string) => api.delete(`/details/${encodeURIComponent(detailId)}`),
};
