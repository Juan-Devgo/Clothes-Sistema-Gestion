import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import type { Container } from '@/container';
import { NotFoundError } from '@/domain/shared/errors';
import { fieldErrorsOf } from '../support/errors';
import type { FixedClock } from '../support/fakes';
import { createTestContainer } from '../support/test-app';

let c: Container;
let db: Database;
let clock: FixedClock;
let ana: { id: string; accountId: string };
let blusa: string;
let jean: string;

beforeEach(() => {
  ({ container: c, db, clock } = createTestContainer({ idPrefix: 'x' }));
  const customer = c.customers.create.execute({ firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' });
  ana = { id: customer.id, accountId: customer.account!.id };
  blusa = c.products.create.execute({ name: 'Blusa', priceMinor: 5_000_000, stock: 3 }).id;
  jean = c.products.create.execute({ name: 'Jean', priceMinor: 8_000_000, stock: 3 }).id;
  c.promos.create.execute({
    name: 'Madres',
    discountType: 'percentage',
    discountValue: 20,
    validFrom: '2026-07-01',
    validTo: '2026-07-31',
    productIds: [blusa],
  });
});

const count = (table: string) => db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n;

type Item = { productId: string; quantity: number; state?: string };
const sell = (items: Item[], extra: Record<string, unknown> = {}) =>
  c.sales.create.execute({ customerId: ana.id, method: 'CASH', items, ...extra } as never);

describe('crear ventas', () => {
  test('de contado: el precio queda fijado con la promoción y la cuenta sigue libre', () => {
    const { sale, mergedIntoSaleId } = sell([{ productId: blusa, quantity: 1 }]);

    expect(mergedIntoSaleId).toBeNull();
    expect(sale).toMatchObject({
      state: 'PAID',
      method: 'CASH',
      currency: 'COP',
      totalMinor: 4_000_000,
      paidMinor: 0,
      productsCount: 1,
      paymentsCount: 0,
      customer: { id: ana.id, firstName: 'Ana', lastName: 'Pérez' },
    });
    expect(sale.details).toEqual([
      expect.objectContaining({
        productId: blusa,
        productName: 'Blusa',
        quantity: 1,
        state: 'PAID',
        listPriceMinor: 5_000_000,
        unitPriceMinor: 4_000_000,
        accountId: null,
      }),
    ]);
    expect(sale.details[0]!.promoId).not.toBeNull();
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
  });

  test('fiada: los detalles se cargan a la cuenta y la deuda sube', () => {
    const { sale } = sell([{ productId: jean, quantity: 2, state: 'CREDIT' }]);

    expect(sale).toMatchObject({ state: 'CREDIT', totalMinor: 16_000_000 });
    expect(sale.details[0]).toMatchObject({ accountId: ana.accountId, paidQuantity: 0 });
    expect(sale.ledger).toMatchObject({ charge: 16_000_000, pending: 16_000_000, paid: 0, balance: 16_000_000 });
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'CREDIT', balance: 16_000_000 });
  });

  test('estados mezclados → COMBINED; el ajuste entra al total', () => {
    const { sale } = sell(
      [
        { productId: blusa, quantity: 1, state: 'PAID' },
        { productId: jean, quantity: 1, state: 'SEPARATE' },
      ],
      { adjustmentMinor: -1_000_000, description: 'Cliente frecuente' },
    );

    expect(sale).toMatchObject({ state: 'COMBINED', totalMinor: 11_000_000, description: 'Cliente frecuente' });
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'COMBINED', balance: 7_000_000 });
  });

  test('primer pago: abona la compra; si la cubre entera, se salda sola', () => {
    const partial = sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
      firstPayment: { amountMinor: 6_000_000, method: 'NEQUI' },
    }).sale;
    expect(partial).toMatchObject({ state: 'CREDIT', paidMinor: 6_000_000, paymentsCount: 1 });
    expect(partial.payments).toEqual([
      expect.objectContaining({ amountMinor: 6_000_000, method: 'NEQUI', saleId: partial.id }),
    ]);
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ balance: 10_000_000 });

    c.sales.delete.execute(partial.id);
    const full = sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
      firstPayment: { amountMinor: 16_000_000, method: 'CASH' },
    }).sale;
    expect(full).toMatchObject({ state: 'PAID' });
    expect(full.details[0]).toMatchObject({ paidQuantity: 2 });
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
  });

  test('primer pago de más o sin deuda: no se guarda nada', () => {
    expect(
      fieldErrorsOf(() =>
        sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
          firstPayment: { amountMinor: 17_000_000, method: 'CASH' },
        }),
      ),
    ).toEqual({ firstPayment: ['El monto supera lo que debe esta compra. Máximo permitido: COP $160.000.'] });

    expect(
      fieldErrorsOf(() =>
        sell([{ productId: blusa, quantity: 1 }], { firstPayment: { amountMinor: 100_000, method: 'CASH' } }),
      ),
    ).toEqual({ firstPayment: ['La venta no deja deuda: no hace falta un pago inicial.'] });

    expect([count('sales'), count('product_details'), count('account_payments')]).toEqual([0, 0, 0]);
  });

  test('lo fiado se suma a la compra abierta; lo de contado se queda en la venta del día', () => {
    const open = sell([{ productId: jean, quantity: 1, state: 'CREDIT' }]).sale;

    const mixed = sell([
      { productId: blusa, quantity: 1, state: 'PAID' },
      { productId: jean, quantity: 1, state: 'CREDIT' },
    ]);
    expect(mixed).toMatchObject({ mergedIntoSaleId: open.id, mergedCount: 1 });
    expect(mixed.sale).toMatchObject({ state: 'PAID', totalMinor: 4_000_000, productsCount: 1 });
    expect(c.sales.get.execute(open.id)).toMatchObject({ productsCount: 2, totalMinor: 16_000_000 });

    // Todo fiado: no queda venta del día; el ajuste y la nota viajan a la compra abierta
    const owedOnly = sell([{ productId: blusa, quantity: 1, state: 'SEPARATE' }], {
      adjustmentMinor: 500_000,
      description: 'Para el viernes',
    });
    expect(owedOnly).toMatchObject({ mergedIntoSaleId: open.id, mergedCount: 1 });
    expect(owedOnly.sale).toMatchObject({
      id: open.id,
      state: 'COMBINED',
      adjustmentMinor: 500_000,
      totalMinor: 20_500_000,
      description: 'Para el viernes',
    });
    expect(count('sales')).toBe(2);
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'COMBINED', balance: 20_500_000 });
  });

  test('una compra saldada no recibe productos nuevos', () => {
    const paid = sell([{ productId: jean, quantity: 1, state: 'CREDIT' }], {
      firstPayment: { amountMinor: 8_000_000, method: 'CASH' },
    }).sale;

    const next = sell([{ productId: jean, quantity: 1, state: 'CREDIT' }]);
    expect(next.mergedIntoSaleId).toBeNull();
    expect(next.sale.id).not.toBe(paid.id);
  });

  test('validación con los mensajes de la app anterior', () => {
    expect(fieldErrorsOf(() => c.sales.create.execute({ customerId: '', method: '', items: [] } as never))).toEqual({
      customerId: ['El cliente es requerido'],
      method: ['El método de pago es requerido'],
      items: ['Los productos son requeridos'],
    });
    expect(fieldErrorsOf(() => sell([{ productId: blusa, quantity: 0, state: 'GRATIS' }], { method: 'BITCOIN' }))).toEqual({
      method: ['Método de pago no válido.'],
      'items.0.quantity': ['La cantidad debe ser mayor a 0'],
      'items.0.state': ['Estado no válido.'],
    });
    expect(fieldErrorsOf(() => sell([{ productId: 'nope', quantity: 1 }]))).toEqual({
      items: ['Uno de los productos no existe.'],
    });
    expect(() =>
      c.sales.create.execute({ customerId: 'nope', method: 'CASH', items: [{ productId: blusa, quantity: 1 }] }),
    ).toThrow(new NotFoundError('Cliente no encontrado.'));
  });
});

describe('leer y borrar ventas', () => {
  test('listado: busca por cliente y ordena por total', () => {
    const luis = c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' });
    sell([{ productId: jean, quantity: 1 }]);
    c.sales.create.execute({ customerId: luis.id, method: 'NEQUI', items: [{ productId: blusa, quantity: 1 }] });

    const page = c.sales.list.execute({ page: 1, pageSize: 10, search: '', fields: [], sort: 'totalMinor', dir: 'asc' });
    expect(page.data.map((sale) => sale.customer.firstName)).toEqual(['Luis', 'Ana']);
    expect(page.data[0]).not.toHaveProperty('details');

    const byName = c.sales.list.execute({ page: 1, pageSize: 10, search: 'gómez', fields: ['customer'], sort: null, dir: 'asc' });
    expect(byName).toMatchObject({ total: 1, data: [{ method: 'NEQUI' }] });
  });

  test('compras de un cliente, de la más nueva a la más vieja', () => {
    const luis = c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' });
    const first = sell([{ productId: jean, quantity: 1 }]).sale;
    c.sales.create.execute({ customerId: luis.id, method: 'NEQUI', items: [{ productId: blusa, quantity: 1 }] });
    clock.advance(60_000);
    const second = sell([{ productId: blusa, quantity: 1 }]).sale;

    expect(c.sales.ofCustomer.execute(ana.id).map((sale) => sale.id)).toEqual([second.id, first.id]);
    expect(c.sales.ofCustomer.execute(ana.id)[0]).toMatchObject({ totalMinor: second.totalMinor, productsCount: 1 });
    expect(() => c.sales.ofCustomer.execute('nope')).toThrow(new NotFoundError('Cliente no encontrado.'));
  });

  test('borrar una venta borra sus pagos y libera la cuenta', () => {
    const { sale } = sell([{ productId: jean, quantity: 1, state: 'CREDIT' }], {
      firstPayment: { amountMinor: 1_000_000, method: 'CASH' },
    });

    c.sales.delete.execute(sale.id);

    expect([count('sales'), count('product_details'), count('account_payments')]).toEqual([0, 0, 0]);
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
    expect(() => c.sales.delete.execute(sale.id)).toThrow(new NotFoundError('Venta no encontrada.'));
    expect(() => c.sales.get.execute(sale.id)).toThrow(new NotFoundError('Venta no encontrada.'));
  });

  test('borrado masivo y exportación', () => {
    const first = sell([{ productId: jean, quantity: 1, state: 'CREDIT' }]).sale;
    const second = c.sales.create.execute({
      customerId: c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' }).id,
      method: 'CASH',
      items: [{ productId: blusa, quantity: 2 }],
    }).sale;

    expect(c.sales.export.execute([second.id]).map((sale) => sale.id)).toEqual([second.id]);
    // Para el Excel: con el cliente y el total, como el listado
    expect(c.sales.export.execute([second.id])[0]).toMatchObject({
      customer: { firstName: 'Luis', lastName: 'Gómez' },
      totalMinor: second.totalMinor,
      productsCount: 1,
    });
    expect(c.sales.deleteMany.execute([first.id, second.id, 'nope'])).toEqual({ deleted: 2 });
    expect(c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
  });
});

describe('cuentas', () => {
  test('libro de la cuenta por bolsillo, también desde el cliente', () => {
    const { sale } = sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
      firstPayment: { amountMinor: 6_000_000, method: 'CASH' },
    });

    const account = c.accounts.get.execute(ana.accountId);
    expect(account).toMatchObject({
      id: ana.accountId,
      customerId: ana.id,
      state: 'CREDIT',
      currency: 'COP',
      balance: 10_000_000,
      totalCharged: 16_000_000,
      totalPaid: 6_000_000,
      available: 6_000_000,
      overpaid: 0,
    });
    expect(account.buckets).toEqual([
      expect.objectContaining({ saleId: sale.id, charge: 16_000_000, paid: 6_000_000, balance: 10_000_000 }),
    ]);
    expect(c.accounts.ofCustomer.execute(ana.id)).toEqual(account);
    expect(() => c.accounts.get.execute('nope')).toThrow(new NotFoundError('Cuenta no encontrada.'));
    expect(() => c.accounts.ofCustomer.execute('nope')).toThrow(new NotFoundError('Cliente no encontrado.'));
  });

  test('borrar un cliente con ventas sigue prohibido', () => {
    sell([{ productId: blusa, quantity: 1 }]);
    expect(() => c.customers.delete.execute(ana.id)).toThrow();
    expect(count('customers')).toBe(1);
  });
});
