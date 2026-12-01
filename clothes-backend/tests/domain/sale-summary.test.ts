import { describe, expect, test } from 'bun:test';
import { LOOSE_BUCKET_ID, buildAccountLedger } from '@/domain/ledger/ledger';
import { buildSaleSummary } from '@/domain/ledger/sale-summary';
import { aDetail, aPayment, aSale, k } from '../support/ledger-builders';

const names = new Map([
  ['blusa', 'Blusa'],
  ['jean', 'Jean'],
]);

const customer = { firstName: 'Ana', lastName: 'Pérez' };

describe('buildSaleSummary', () => {
  test('productos menos pagos da la deuda real del bolsillo', () => {
    const sale = aSale({ state: 'COMBINED' });
    const details = [
      aDetail({ saleId: sale.id, productId: 'blusa', state: 'PAID', unitPrice: k(30) }),
      aDetail({ saleId: sale.id, productId: 'jean', quantity: 2, unitPrice: k(50) }),
    ];
    const payments = [
      aPayment({ saleId: sale.id, amount: k(20), createdAt: '2026-07-05T15:00:00.000Z' }),
      aPayment({ saleId: sale.id, amount: k(10), createdAt: '2026-07-03T15:00:00.000Z' }),
    ];

    const ledger = buildAccountLedger({ details, payments, sales: [sale] });
    const bucket = ledger.buckets[sale.id]!;
    const summary = buildSaleSummary(bucket, customer, names);

    expect(summary.customerName).toBe('Ana Pérez');
    expect(summary.kind).toBe('sale');
    expect(summary.date).toBe(sale.createdAt);
    expect(summary.products).toEqual([
      { name: 'Blusa', date: details[0]!.createdAt, unitPrice: k(30), quantity: 1, subtotal: k(30) },
      { name: 'Jean', date: details[1]!.createdAt, unitPrice: k(50), quantity: 2, subtotal: k(100) },
    ]);
    expect(summary.productsTotal).toBe(k(130));
    // Lo pagado de contado va primero; los abonos, del más viejo al más nuevo
    expect(summary.payments.map((row) => row.amount)).toEqual([k(30), k(10), k(20)]);
    expect(summary.paymentsTotal).toBe(k(60));
    expect(summary.debt).toBe(k(70));
    expect(summary.debt).toBe(bucket.balance);
  });

  test('un incremento entra como cargo y un descuento como pago', () => {
    const surcharged = aSale({ adjustment: k(5) });
    const discounted = aSale({ adjustment: -k(5) });
    const details = [
      aDetail({ saleId: surcharged.id, productId: 'blusa', unitPrice: k(30) }),
      aDetail({ saleId: discounted.id, productId: 'blusa', unitPrice: k(30) }),
    ];

    const ledger = buildAccountLedger({ details, payments: [], sales: [surcharged, discounted] });

    const up = buildSaleSummary(ledger.buckets[surcharged.id]!, customer, names);
    expect(up.products.at(-1)).toMatchObject({ name: 'Ajuste', subtotal: k(5) });
    expect(up.debt).toBe(k(35));

    const down = buildSaleSummary(ledger.buckets[discounted.id]!, customer, names);
    expect(down.payments.at(-1)?.amount).toBe(k(5));
    expect(down.debt).toBe(k(25));
  });

  test('el bolsillo suelto se identifica como productos de la cuenta', () => {
    const detail = aDetail({ productId: 'desconocido' });
    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [] });

    const summary = buildSaleSummary(ledger.buckets[LOOSE_BUCKET_ID]!, customer, names);

    expect(summary.kind).toBe('loose');
    expect(summary.products[0]?.name).toBe('Producto');
  });
});
