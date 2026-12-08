import { beforeEach, describe, expect, test } from 'bun:test';
import type { Container } from '@/container';
import { NotFoundError } from '@/domain/shared/errors';
import { asyncFieldErrorsOf } from '../support/errors';
import type { FixedClock } from '../support/fakes';
import { countRows, describeEachEngine, type TestDatabase } from '../support/engines';
import { useTestContainer } from '../support/test-app';

let c: Container;
let db: TestDatabase;
let clock: FixedClock;
let ana: { id: string; accountId: string };
let blusa: string;
let jean: string;

describeEachEngine('ventas', (engine) => {
  const container = useTestContainer(engine, { idPrefix: 'x' });
  beforeEach(async () => {
    ({ container: c, db, clock } = container());
    const customer = await c.customers.create.execute({ firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' });
    ana = { id: customer.id, accountId: customer.account!.id };
    blusa = (await c.products.create.execute({ name: 'Blusa', priceMinor: 5_000_000, stock: 3 })).id;
    jean = (await c.products.create.execute({ name: 'Jean', priceMinor: 8_000_000, stock: 3 })).id;
    await c.promos.create.execute({
      name: 'Madres',
      discountType: 'percentage',
      discountValue: 20,
      validFrom: '2026-07-01',
      validTo: '2026-07-31',
      productIds: [blusa],
    });
  });

  const count = (table: string) => countRows(db, table);

  type Item = { productId: string; quantity: number; state?: string };
  const sell = (items: Item[], extra: Record<string, unknown> = {}) =>
    c.sales.create.execute({ customerId: ana.id, method: 'CASH', items, ...extra } as never);

  describe('crear ventas', () => {
    test('de contado: el precio queda fijado con la promoción y la cuenta sigue libre', async () => {
      const { sale, mergedIntoSaleId } = await sell([{ productId: blusa, quantity: 1 }]);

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
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
    });

    test('fiada: los detalles se cargan a la cuenta y la deuda sube', async () => {
      const { sale } = await sell([{ productId: jean, quantity: 2, state: 'CREDIT' }]);

      expect(sale).toMatchObject({ state: 'CREDIT', totalMinor: 16_000_000 });
      expect(sale.details[0]).toMatchObject({ accountId: ana.accountId, paidQuantity: 0 });
      expect(sale.ledger).toMatchObject({ charge: 16_000_000, pending: 16_000_000, paid: 0, balance: 16_000_000 });
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'CREDIT', balance: 16_000_000 });
    });

    test('estados mezclados → COMBINED; el ajuste entra al total', async () => {
      const { sale } = await sell(
        [
          { productId: blusa, quantity: 1, state: 'PAID' },
          { productId: jean, quantity: 1, state: 'SEPARATE' },
        ],
        { adjustmentMinor: -1_000_000, description: 'Cliente frecuente' },
      );

      expect(sale).toMatchObject({ state: 'COMBINED', totalMinor: 11_000_000, description: 'Cliente frecuente' });
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'COMBINED', balance: 7_000_000 });
    });

    test('primer pago: abona la compra; si la cubre entera, se salda sola', async () => {
      const partial = (await sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
        firstPayment: { amountMinor: 6_000_000, method: 'NEQUI' },
      })).sale;
      expect(partial).toMatchObject({ state: 'CREDIT', paidMinor: 6_000_000, paymentsCount: 1 });
      expect(partial.payments).toEqual([
        expect.objectContaining({ amountMinor: 6_000_000, method: 'NEQUI', saleId: partial.id }),
      ]);
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ balance: 10_000_000 });

      await c.sales.delete.execute(partial.id);
      const full = (await sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
        firstPayment: { amountMinor: 16_000_000, method: 'CASH' },
      })).sale;
      expect(full).toMatchObject({ state: 'PAID' });
      expect(full.details[0]).toMatchObject({ paidQuantity: 2 });
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
    });

    test('primer pago de más o sin deuda: no se guarda nada', async () => {
      expect(
        await asyncFieldErrorsOf(() =>
          sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
            firstPayment: { amountMinor: 17_000_000, method: 'CASH' },
          }),
        ),
      ).toEqual({ firstPayment: ['El monto supera lo que debe esta compra. Máximo permitido: COP $160.000.'] });

      expect(
        await asyncFieldErrorsOf(() =>
          sell([{ productId: blusa, quantity: 1 }], { firstPayment: { amountMinor: 100_000, method: 'CASH' } }),
        ),
      ).toEqual({ firstPayment: ['La venta no deja deuda: no hace falta un pago inicial.'] });

      expect(await Promise.all([count('sales'), count('product_details'), count('account_payments')])).toEqual([0, 0, 0]);
    });

    test('lo fiado se suma a la compra abierta; lo de contado se queda en la venta del día', async () => {
      const open = (await sell([{ productId: jean, quantity: 1, state: 'CREDIT' }])).sale;

      const mixed = await sell([
        { productId: blusa, quantity: 1, state: 'PAID' },
        { productId: jean, quantity: 1, state: 'CREDIT' },
      ]);
      expect(mixed).toMatchObject({ mergedIntoSaleId: open.id, mergedCount: 1 });
      expect(mixed.sale).toMatchObject({ state: 'PAID', totalMinor: 4_000_000, productsCount: 1 });
      expect(await c.sales.get.execute(open.id)).toMatchObject({ productsCount: 2, totalMinor: 16_000_000 });

      // Todo fiado: no queda venta del día; el ajuste y la nota viajan a la compra abierta
      const owedOnly = await sell([{ productId: blusa, quantity: 1, state: 'SEPARATE' }], {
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
      expect(await count('sales')).toBe(2);
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'COMBINED', balance: 20_500_000 });
    });

    test('una compra saldada no recibe productos nuevos', async () => {
      const paid = (await sell([{ productId: jean, quantity: 1, state: 'CREDIT' }], {
        firstPayment: { amountMinor: 8_000_000, method: 'CASH' },
      })).sale;

      const next = await sell([{ productId: jean, quantity: 1, state: 'CREDIT' }]);
      expect(next.mergedIntoSaleId).toBeNull();
      expect(next.sale.id).not.toBe(paid.id);
    });

    test('el método solo es obligatorio si algo se pagó de contado', async () => {
      const credit = await sell([{ productId: jean, quantity: 1, state: 'CREDIT' }], { method: null });
      expect(credit.sale).toMatchObject({ state: 'CREDIT', method: null });
      const separate = await c.sales.create.execute({
        customerId: (await c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' })).id,
        method: '',
        items: [{ productId: blusa, quantity: 1, state: 'SEPARATE' }],
      });
      expect(separate.sale).toMatchObject({ state: 'SEPARATE', method: null });

      const required = { method: ['El método de pago es requerido'] };
      expect(await asyncFieldErrorsOf(() => sell([{ productId: jean, quantity: 1 }], { method: null }))).toEqual(required);
      expect(
        await asyncFieldErrorsOf(() =>
          sell(
            [
              { productId: jean, quantity: 1, state: 'PAID' },
              { productId: blusa, quantity: 1, state: 'CREDIT' },
            ],
            { method: undefined },
          ),
        ),
      ).toEqual(required);
    });

    test('validación con los mensajes de la app anterior', async () => {
      expect(await asyncFieldErrorsOf(() => c.sales.create.execute({ customerId: '', method: '', items: [{ productId: blusa, quantity: 1 }] } as never))).toEqual({
        customerId: ['El cliente es requerido'],
        method: ['El método de pago es requerido'],
      });
      expect(await asyncFieldErrorsOf(() => c.sales.create.execute({ customerId: ana.id, items: [] } as never))).toEqual({
        items: ['Los productos son requeridos'],
      });
      expect(await asyncFieldErrorsOf(() => sell([{ productId: blusa, quantity: 0, state: 'GRATIS' }], { method: 'BITCOIN' }))).toEqual({
        method: ['Método de pago no válido.'],
        'items.0.quantity': ['La cantidad debe ser mayor a 0'],
        'items.0.state': ['Estado no válido.'],
      });
      expect(await asyncFieldErrorsOf(() => sell([{ productId: 'nope', quantity: 1 }]))).toEqual({
        items: ['Uno de los productos no existe.'],
      });
      await expect(c.sales.create.execute({ customerId: 'nope', method: 'CASH', items: [{ productId: blusa, quantity: 1 }] }),
      ).rejects.toThrow(new NotFoundError('Cliente no encontrado.'));
    });
  });

  describe('leer y borrar ventas', () => {
    test('listado: busca por cliente y ordena por total', async () => {
      const luis = await c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' });
      await sell([{ productId: jean, quantity: 1 }]);
      await c.sales.create.execute({ customerId: luis.id, method: 'NEQUI', items: [{ productId: blusa, quantity: 1 }] });

      const page = await c.sales.list.execute({ page: 1, pageSize: 10, search: '', fields: [], sort: 'totalMinor', dir: 'asc' });
      expect(page.data.map((sale) => sale.customer.firstName)).toEqual(['Luis', 'Ana']);
      expect(page.data[0]).not.toHaveProperty('details');

      const byName = await c.sales.list.execute({ page: 1, pageSize: 10, search: 'gómez', fields: ['customer'], sort: null, dir: 'asc' });
      expect(byName).toMatchObject({ total: 1, data: [{ method: 'NEQUI' }] });
    });

    test('compras de un cliente, de la más nueva a la más vieja', async () => {
      const luis = await c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' });
      const first = (await sell([{ productId: jean, quantity: 1 }])).sale;
      await c.sales.create.execute({ customerId: luis.id, method: 'NEQUI', items: [{ productId: blusa, quantity: 1 }] });
      clock.advance(60_000);
      const second = (await sell([{ productId: blusa, quantity: 1 }])).sale;

      expect((await c.sales.ofCustomer.execute(ana.id)).map((sale) => sale.id)).toEqual([second.id, first.id]);
      expect((await c.sales.ofCustomer.execute(ana.id))[0]).toMatchObject({ totalMinor: second.totalMinor, productsCount: 1 });
      await expect(c.sales.ofCustomer.execute('nope')).rejects.toThrow(new NotFoundError('Cliente no encontrado.'));
    });

    test('borrar una venta borra sus pagos y libera la cuenta', async () => {
      const { sale } = await sell([{ productId: jean, quantity: 1, state: 'CREDIT' }], {
        firstPayment: { amountMinor: 1_000_000, method: 'CASH' },
      });

      await c.sales.delete.execute(sale.id);

      expect(await Promise.all([count('sales'), count('product_details'), count('account_payments')])).toEqual([0, 0, 0]);
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
      await expect(c.sales.delete.execute(sale.id)).rejects.toThrow(new NotFoundError('Venta no encontrada.'));
      await expect(c.sales.get.execute(sale.id)).rejects.toThrow(new NotFoundError('Venta no encontrada.'));
    });

    test('borrado masivo y exportación', async () => {
      const first = (await sell([{ productId: jean, quantity: 1, state: 'CREDIT' }])).sale;
      const second = (await c.sales.create.execute({
        customerId: (await c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' })).id,
        method: 'CASH',
        items: [{ productId: blusa, quantity: 2 }],
      })).sale;

      expect((await c.sales.export.execute([second.id])).map((sale) => sale.id)).toEqual([second.id]);
      // Para el Excel: con el cliente y el total, como el listado
      expect((await c.sales.export.execute([second.id]))[0]).toMatchObject({
        customer: { firstName: 'Luis', lastName: 'Gómez' },
        totalMinor: second.totalMinor,
        productsCount: 1,
      });
      expect(await c.sales.deleteMany.execute([first.id, second.id, 'nope'])).toEqual({ deleted: 2 });
      expect(await c.accounts.get.execute(ana.accountId)).toMatchObject({ state: 'FREE', balance: 0 });
    });
  });

  describe('cuentas', () => {
    test('libro de la cuenta por bolsillo, también desde el cliente', async () => {
      const { sale } = await sell([{ productId: jean, quantity: 2, state: 'CREDIT' }], {
        firstPayment: { amountMinor: 6_000_000, method: 'CASH' },
      });

      const account = await c.accounts.get.execute(ana.accountId);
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
      expect(await c.accounts.ofCustomer.execute(ana.id)).toEqual(account);
      await expect(c.accounts.get.execute('nope')).rejects.toThrow(new NotFoundError('Cuenta no encontrada.'));
      await expect(c.accounts.ofCustomer.execute('nope')).rejects.toThrow(new NotFoundError('Cliente no encontrado.'));
    });

    test('borrar un cliente con ventas sigue prohibido', async () => {
      await sell([{ productId: blusa, quantity: 1 }]);
      await expect(c.customers.delete.execute(ana.id)).rejects.toThrow();
      expect(await count('customers')).toBe(1);
    });
  });
});
