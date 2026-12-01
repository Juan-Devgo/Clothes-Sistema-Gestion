/**
 * Resumen de una compra para el cliente
 *
 * Aplana un bolsillo del libro en lo que el cliente necesita ver: qué se llevó,
 * cuánto costó, qué abonó y qué queda debiendo. Las fechas salen en ISO; el
 * formato para mostrarlas es cosa del frontend.
 *
 * Los productos pagados en el momento entran en la lista (el cliente se los
 * llevó) y se suman a los pagos como una línea aparte, para que
 * `productos − pagos = deuda` cuadre con `bucket.balance`. El ajuste manual
 * entra igual: como cargo si incrementa, como pago si descuenta.
 */

import { isOwedState } from '@/domain/catalog/states';
import type { CurrencyCode, Minor } from '@/domain/shared/money';
import { LOOSE_BUCKET_ID, getDetailSubtotal, type LedgerBucket } from './ledger';

export interface SummaryProductRow {
  name: string;
  date: string;
  unitPrice: Minor;
  quantity: number;
  subtotal: Minor;
}

export interface SummaryPaymentRow {
  date: string;
  amount: Minor;
}

export interface SaleSummary {
  customerName: string;
  /** `sale`: una compra; `loose`: los productos cargados directo a la cuenta */
  kind: 'sale' | 'loose';
  /** Fecha de la venta, o la del cargo más viejo; `null` si no hay ninguna */
  date: string | null;
  currency: CurrencyCode;
  products: SummaryProductRow[];
  productsTotal: Minor;
  payments: SummaryPaymentRow[];
  paymentsTotal: Minor;
  /** `productsTotal - paymentsTotal`; nunca negativa */
  debt: Minor;
}

export interface SummaryCustomer {
  firstName: string;
  lastName: string;
}

function getBucketDate(bucket: LedgerBucket): string {
  return bucket.sale?.createdAt || bucket.date;
}

export function buildSaleSummary(
  bucket: LedgerBucket,
  customer: SummaryCustomer,
  productNames: ReadonlyMap<string, string>,
): SaleSummary {
  const bucketDate = getBucketDate(bucket);

  const products: SummaryProductRow[] = bucket.entries.map(({ detail }) => ({
    name: productNames.get(detail.productId) ?? 'Producto',
    date: detail.createdAt,
    unitPrice: detail.unitPrice,
    quantity: detail.quantity,
    subtotal: getDetailSubtotal(detail),
  }));

  if (bucket.adjustment > 0) {
    products.push({
      name: 'Ajuste',
      date: bucketDate,
      unitPrice: bucket.adjustment,
      quantity: 1,
      subtotal: bucket.adjustment,
    });
  }

  const payments: SummaryPaymentRow[] = [...bucket.payments]
    .sort((a, b) => (new Date(a.createdAt).getTime() || 0) - (new Date(b.createdAt).getTime() || 0))
    .map((payment) => ({ date: payment.createdAt, amount: payment.amount }));

  // Lo que no quedó fiado ya está pagado
  const paidOnTheSpot = bucket.entries
    .filter(({ detail }) => !isOwedState(detail.state))
    .reduce((total, { detail }) => total + getDetailSubtotal(detail), 0);

  if (paidOnTheSpot > 0) payments.unshift({ date: bucketDate, amount: paidOnTheSpot });
  if (bucket.adjustment < 0) payments.push({ date: bucketDate, amount: -bucket.adjustment });

  const productsTotal = products.reduce((total, row) => total + row.subtotal, 0);
  const paymentsTotal = payments.reduce((total, row) => total + row.amount, 0);

  return {
    customerName: `${customer.firstName} ${customer.lastName}`.trim(),
    kind: bucket.id === LOOSE_BUCKET_ID ? 'loose' : 'sale',
    date: bucketDate || null,
    currency: bucket.entries[0]?.detail.currency ?? bucket.payments[0]?.currency ?? 'COP',
    products,
    productsTotal,
    payments,
    paymentsTotal,
    debt: Math.max(0, productsTotal - paymentsTotal),
  };
}
