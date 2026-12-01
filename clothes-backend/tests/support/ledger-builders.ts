import type {
  LedgerDetail,
  LedgerPayment,
  LedgerSale,
} from '@/domain/ledger/ledger';

/** Miles de pesos en unidades mínimas: `k(50)` → COP 50.000 */
export const k = (thousands: number) => thousands * 1000 * 100;

let sequence = 0;
const nextId = (prefix: string) => `${prefix}-${++sequence}`;

export function aSale(overrides: Partial<LedgerSale> = {}): LedgerSale {
  return {
    id: overrides.id ?? nextId('sale'),
    state: 'CREDIT',
    adjustment: 0,
    currency: 'COP',
    createdAt: '2026-07-01T15:00:00.000Z',
    ...overrides,
  };
}

export function aDetail(overrides: Partial<LedgerDetail> = {}): LedgerDetail {
  return {
    id: overrides.id ?? nextId('detail'),
    productId: 'product-1',
    saleId: null,
    state: 'CREDIT',
    quantity: 1,
    paidQuantity: 0,
    unitPrice: k(50),
    currency: 'COP',
    createdAt: '2026-07-01T15:00:00.000Z',
    ...overrides,
  };
}

export function aPayment(overrides: Partial<LedgerPayment> = {}): LedgerPayment {
  return {
    id: overrides.id ?? nextId('payment'),
    saleId: null,
    amount: k(10),
    currency: 'COP',
    createdAt: '2026-07-02T15:00:00.000Z',
    ...overrides,
  };
}
