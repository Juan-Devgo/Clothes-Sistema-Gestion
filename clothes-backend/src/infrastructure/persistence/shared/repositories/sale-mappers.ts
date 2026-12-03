import type { DetailRecord, PaymentRecord, SaleRecord } from '@/domain/sale/sale';
import type { DetailRow, PaymentRow, SaleRow } from '../dao-ports/sale';

/** Filas ↔ registros de ventas, detalles y abonos */

export function saleToRow(sale: SaleRecord): SaleRow {
  return {
    id: sale.id,
    customer_id: sale.customerId,
    method: sale.method,
    state: sale.state,
    adjustment_minor: sale.adjustmentMinor,
    currency: sale.currency,
    description: sale.description,
    created_at: sale.createdAt,
    updated_at: sale.updatedAt,
  };
}

export function saleFromRow(row: SaleRow): SaleRecord {
  return {
    id: row.id,
    customerId: row.customer_id,
    method: row.method,
    state: row.state,
    adjustmentMinor: row.adjustment_minor,
    currency: row.currency,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function detailToRow(detail: DetailRecord): DetailRow {
  return {
    id: detail.id,
    product_id: detail.productId,
    sale_id: detail.saleId,
    account_id: detail.accountId,
    quantity: detail.quantity,
    paid_quantity: detail.paidQuantity,
    state: detail.state,
    list_price_minor: detail.listPriceMinor,
    unit_price_minor: detail.unitPriceMinor,
    currency: detail.currency,
    promo_id: detail.promoId,
    created_at: detail.createdAt,
    updated_at: detail.updatedAt,
  };
}

export function detailFromRow(row: DetailRow): DetailRecord {
  return {
    id: row.id,
    productId: row.product_id,
    saleId: row.sale_id,
    accountId: row.account_id,
    quantity: row.quantity,
    paidQuantity: row.paid_quantity,
    state: row.state,
    listPriceMinor: row.list_price_minor,
    unitPriceMinor: row.unit_price_minor,
    currency: row.currency,
    promoId: row.promo_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function paymentToRow(payment: PaymentRecord): PaymentRow {
  return {
    id: payment.id,
    account_id: payment.accountId,
    sale_id: payment.saleId,
    method: payment.method,
    amount_minor: payment.amountMinor,
    currency: payment.currency,
    created_at: payment.createdAt,
    updated_at: payment.updatedAt,
  };
}

export function paymentFromRow(row: PaymentRow): PaymentRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    saleId: row.sale_id,
    method: row.method,
    amountMinor: row.amount_minor,
    currency: row.currency,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
