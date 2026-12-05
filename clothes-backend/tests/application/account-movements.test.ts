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

describeEachEngine('movimientos de la cuenta', (engine) => {
  const container = useTestContainer(engine, { idPrefix: 'x' });
  beforeEach(async () => {
    ({ container: c, db, clock } = container());
    const customer = await c.customers.create.execute({ firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' });
    ana = { id: customer.id, accountId: customer.account!.id };
    blusa = (await c.products.create.execute({ name: 'Blusa', priceMinor: 5_000_000, stock: 3 })).id;
    jean = (await c.products.create.execute({ name: 'Jean', priceMinor: 8_000_000, stock: 3 })).id;
  });

  const count = (table: string) => countRows(db, table);
  const account = () => c.accounts.get.execute(ana.accountId);

  /** Jean ×2 a crédito: la compra debe COP 160.000 */
  const creditSale = async () =>
    (await c.sales.create.execute({
      customerId: ana.id,
      method: 'CASH',
      items: [{ productId: jean, quantity: 2, state: 'CREDIT' }],
    })).sale;

  describe('abonos', () => {
    test('registrar, editar y borrar mueven la deuda de su compra', async () => {
      const sale = await creditSale();

      const payment = await c.payments.create.execute(ana.accountId, { amountMinor: 6_000_000, method: 'NEQUI', saleId: sale.id });
      expect(payment).toMatchObject({ accountId: ana.accountId, saleId: sale.id, amountMinor: 6_000_000, currency: 'COP' });
      expect(await account()).toMatchObject({ balance: 10_000_000, state: 'CREDIT' });
      expect(await c.payments.list.execute(ana.accountId)).toEqual([payment]);

      const raised = await c.payments.update.execute(payment.id, { amountMinor: 16_000_000 });
      expect(raised).toMatchObject({ amountMinor: 16_000_000, method: 'NEQUI' });
      expect(await account()).toMatchObject({ balance: 0, state: 'FREE' });
      expect(await c.sales.get.execute(sale.id)).toMatchObject({ state: 'PAID', details: [{ paidQuantity: 2 }] });

      // Al bajar el abono, las unidades sin respaldo se sueltan y la compra se reabre
      await c.payments.update.execute(payment.id, { amountMinor: 8_000_000, method: 'CASH' });
      expect(await c.sales.get.execute(sale.id)).toMatchObject({ state: 'CREDIT', details: [{ paidQuantity: 1 }] });

      await c.payments.delete.execute(payment.id);
      expect(await account()).toMatchObject({ balance: 16_000_000, totalPaid: 0 });
      expect((await c.sales.get.execute(sale.id)).details[0]).toMatchObject({ paidQuantity: 0 });
      await expect(c.payments.delete.execute(payment.id)).rejects.toThrow(new NotFoundError('Pago no encontrado.'));
    });

    test('el tope es lo que debe su compra, con los mensajes de la app anterior', async () => {
      const sale = await creditSale();

      expect(
        await asyncFieldErrorsOf(() => c.payments.create.execute(ana.accountId, { amountMinor: 17_000_000, method: 'CASH', saleId: sale.id })),
      ).toEqual({ amountMinor: ['El monto supera lo que debe esta compra. Máximo permitido: COP $160.000.'] });
      expect(await asyncFieldErrorsOf(() => c.payments.create.execute(ana.accountId, { amountMinor: 100, method: 'CASH' }))).toEqual({
        amountMinor: ['Los productos sueltos de esta cuenta no tienen deuda pendiente.'],
      });

      const full = await c.payments.create.execute(ana.accountId, { amountMinor: 16_000_000, method: 'CASH', saleId: sale.id });
      expect(await asyncFieldErrorsOf(() => c.payments.create.execute(ana.accountId, { amountMinor: 100, method: 'CASH', saleId: sale.id }))).toEqual({
        amountMinor: ['Esta compra ya está saldada: no se puede abonar más.'],
      });
      expect(await asyncFieldErrorsOf(() => c.payments.update.execute(full.id, { amountMinor: 16_000_100 }))).toEqual({
        amountMinor: ['Esta compra ya está cubierta: el pago solo puede bajarse. Registra un pago nuevo para la deuda actual.'],
      });
    });

    test('validación y referencias', async () => {
      expect(await asyncFieldErrorsOf(() => c.payments.create.execute(ana.accountId, { amountMinor: 0, method: '' } as never))).toEqual({
        amountMinor: ['El monto debe ser mayor a 0'],
        method: ['El método de pago es requerido'],
      });

      const luis = await c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' });
      const other = await c.sales.create.execute({ customerId: luis.id, method: 'CASH', items: [{ productId: jean, quantity: 1, state: 'CREDIT' }] });
      expect(
        await asyncFieldErrorsOf(() => c.payments.create.execute(ana.accountId, { amountMinor: 100, method: 'CASH', saleId: other.sale.id })),
      ).toEqual({ saleId: ['La compra no es de este cliente.'] });

      await expect(c.payments.create.execute('nope', { amountMinor: 100, method: 'CASH' })).rejects.toThrow(
        new NotFoundError('Cuenta no encontrada.'),
      );
      await expect(c.payments.update.execute('nope', { amountMinor: 100 })).rejects.toThrow(new NotFoundError('Pago no encontrado.'));
    });
  });

  describe('unidades pagadas', () => {
    test('marcar con lo abonado; desmarcar devuelve la plata', async () => {
      const sale = await creditSale();
      const detail = sale.details[0]!;
      await c.payments.create.execute(ana.accountId, { amountMinor: 10_000_000, method: 'CASH', saleId: sale.id });

      const marked = await c.details.setPaidUnits.execute(detail.id, { paidQuantity: 1 });
      expect(marked).toMatchObject({
        applied: 1,
        available: 2_000_000,
        message: '1 de 2 unidades de Jean quedan pagadas.',
        detail: { id: detail.id, paidQuantity: 1, productName: 'Jean' },
      });

      expect(await asyncFieldErrorsOf(() => c.details.setPaidUnits.execute(detail.id, { paidQuantity: 2 }))).toEqual({
        paidQuantity: ['Saldo insuficiente: faltan COP $60.000 para pagar 1 unidad(es) de esta compra.'],
      });
      expect(await asyncFieldErrorsOf(() => c.details.setPaidUnits.execute(detail.id, { paidQuantity: 3 }))).toEqual({
        paidQuantity: ['Solo se pueden marcar entre 0 y 2 unidades.'],
      });

      expect(await c.details.setPaidUnits.execute(detail.id, { paidQuantity: 0 })).toMatchObject({
        applied: 0,
        message: 'Se liberó el pago de Jean.',
      });
    });

    test('si el abono cubre la compra, sigue pagada aunque se desmarque', async () => {
      const sale = await creditSale();
      await c.payments.create.execute(ana.accountId, { amountMinor: 16_000_000, method: 'CASH', saleId: sale.id });

      expect(await c.details.setPaidUnits.execute(sale.details[0]!.id, { paidQuantity: 0 })).toMatchObject({
        applied: 2,
        message: 'El abono cubre esta compra completa: Jean sigue pagado.',
      });
    });

    test('un producto de contado no se marca', async () => {
      const sale = (await c.sales.create.execute({ customerId: ana.id, method: 'CASH', items: [{ productId: blusa, quantity: 1 }] })).sale;
      expect(await asyncFieldErrorsOf(() => c.details.setPaidUnits.execute(sale.details[0]!.id, { paidQuantity: 1 }))).toEqual({
        paidQuantity: ['Este producto no quedó fiado: no hay nada que saldar.'],
      });
      await expect(c.details.setPaidUnits.execute('nope', { paidQuantity: 1 })).rejects.toThrow(
        new NotFoundError('No se encontró el producto.'),
      );
    });
  });

  describe('productos de la cuenta', () => {
    test('cargar productos a una compra y quitarlos', async () => {
      const sale = await creditSale();

      const added = await c.details.add.execute(ana.accountId, {
        saleId: sale.id,
        items: [
          { productId: blusa, quantity: 1, state: 'SEPARATE' },
          { productId: jean, quantity: 1, state: 'CREDIT' },
        ],
      });
      expect(added.map((detail) => detail.productName)).toEqual(['Blusa', 'Jean']);
      expect(added[0]).toMatchObject({ saleId: sale.id, accountId: ana.accountId, unitPriceMinor: 5_000_000 });
      expect(await c.sales.get.execute(sale.id)).toMatchObject({ state: 'COMBINED', totalMinor: 29_000_000, productsCount: 3 });
      expect(await account()).toMatchObject({ balance: 29_000_000, state: 'COMBINED' });
      expect((await c.details.ofAccount.execute(ana.accountId)).map((detail) => detail.productName)).toEqual(['Jean', 'Blusa', 'Jean']);

      await c.details.delete.execute(added[0]!.id);
      expect(await c.sales.get.execute(sale.id)).toMatchObject({ state: 'CREDIT', totalMinor: 24_000_000 });
      await expect(c.details.delete.execute(added[0]!.id)).rejects.toThrow(new NotFoundError('No se encontró el producto.'));
    });

    test('la compra es requerida y debe ser del cliente', async () => {
      expect(await asyncFieldErrorsOf(() => c.details.add.execute(ana.accountId, { saleId: '', items: [] }))).toEqual({
        saleId: ['La compra es requerida'],
        items: ['Los productos son requeridos'],
      });

      const luis = await c.customers.create.execute({ firstName: 'Luis', lastName: 'Gómez', phone: '+573002222222' });
      const other = await c.sales.create.execute({ customerId: luis.id, method: 'CASH', items: [{ productId: jean, quantity: 1 }] });
      expect(
        await asyncFieldErrorsOf(() => c.details.add.execute(ana.accountId, { saleId: other.sale.id, items: [{ productId: blusa, quantity: 1 }] })),
      ).toEqual({ saleId: ['La compra no es de este cliente.'] });
      expect(await count('product_details')).toBe(1);
    });
  });

  describe('editar ventas', () => {
    test('campos sueltos y productos: conserva los que siguen, agrega y quita', async () => {
      const sale = await creditSale();
      await c.payments.create.execute(ana.accountId, { amountMinor: 8_000_000, method: 'CASH', saleId: sale.id });
      await c.details.setPaidUnits.execute(sale.details[0]!.id, { paidQuantity: 1 });
      // La promo llega después: lo ya vendido conserva su precio
      await c.promos.create.execute({
        name: 'Julio',
        discountType: 'fixed',
        discountValue: 1_000_000,
        validFrom: '2026-07-01',
        validTo: '2026-07-31',
        productIds: [jean, blusa],
      });

      const updated = await c.sales.update.execute(sale.id, {
        method: 'NEQUI',
        adjustmentMinor: -500_000,
        items: [
          { id: sale.details[0]!.id, productId: jean, quantity: 3, state: 'CREDIT' },
          { productId: blusa, quantity: 1, state: 'PAID' },
        ],
      });

      expect(updated).toMatchObject({ method: 'NEQUI', adjustmentMinor: -500_000, state: 'COMBINED', productsCount: 2 });
      expect(updated.details).toEqual([
        expect.objectContaining({ id: sale.details[0]!.id, quantity: 3, paidQuantity: 1, unitPriceMinor: 8_000_000 }),
        expect.objectContaining({ productId: blusa, unitPriceMinor: 4_000_000, accountId: null }),
      ]);
      expect(updated.totalMinor).toBe(24_000_000 + 4_000_000 - 500_000);

      const onlyBlusa = await c.sales.update.execute(sale.id, {
        items: [{ id: updated.details[1]!.id, productId: blusa, quantity: 1, state: 'PAID' }],
      });
      expect(onlyBlusa).toMatchObject({ state: 'PAID', productsCount: 1 });
    });

    test('el método se puede quitar mientras no haya nada pagado de contado', async () => {
      const sale = await creditSale();
      expect(await c.sales.update.execute(sale.id, { method: null })).toMatchObject({ method: null, state: 'CREDIT' });
      expect(await c.sales.update.execute(sale.id, { description: 'Sin cambios de método' })).toMatchObject({ method: null });

      const required = { method: ['El método de pago es requerido'] };
      const paid = [{ id: sale.details[0]!.id, productId: jean, quantity: 1, state: 'PAID' }];
      expect(await asyncFieldErrorsOf(() => c.sales.update.execute(sale.id, { items: paid }))).toEqual(required);
      expect(await c.sales.update.execute(sale.id, { method: 'CASH', items: paid })).toMatchObject({ method: 'CASH', state: 'PAID' });
      expect(await asyncFieldErrorsOf(() => c.sales.update.execute(sale.id, { method: '' }))).toEqual(required);
    });

    test('validación al editar', async () => {
      const sale = await creditSale();
      expect(await asyncFieldErrorsOf(() => c.sales.update.execute(sale.id, { method: 'BITCOIN', items: [] }))).toEqual({
        method: ['Método de pago no válido.'],
        items: ['Los productos son requeridos'],
      });
      expect(
        await asyncFieldErrorsOf(() => c.sales.update.execute(sale.id, { items: [{ id: 'nope', productId: jean, quantity: 1 }] })),
      ).toEqual({ items: ['Uno de los productos no es de esta compra.'] });
      await expect(c.sales.update.execute('nope', { method: 'CASH' })).rejects.toThrow(new NotFoundError('Venta no encontrada.'));
    });

    test('notas: se anexan a la descripción, nunca la reemplazan', async () => {
      const sale = (await c.sales.create.execute({
        customerId: ana.id,
        method: 'CASH',
        description: 'Primera visita',
        items: [{ productId: jean, quantity: 1, state: 'CREDIT' }],
      })).sale;

      const noted = await c.sales.appendNote.execute(sale.id, { description: 'Viene el viernes', productNames: ['Blusa', 'Jean'] });
      expect(noted.description).toBe(
        'Primera visita\nActualización del 1 jul 2026:\nSe agregan los siguientes productos:\n* Blusa\n* Jean\nViene el viernes',
      );
      expect(await asyncFieldErrorsOf(() => c.sales.appendNote.execute(sale.id, { description: ' ' }))).toEqual({
        description: ['La descripción es requerida'],
      });
    });
  });

  describe('resúmenes de compra', () => {
    test('uno por compra, de la más nueva a la más vieja, con la resta que da el saldo del libro', async () => {
      const paid = (await c.sales.create.execute({ customerId: ana.id, method: 'CASH', items: [{ productId: blusa, quantity: 1, state: 'PAID' }] })).sale;
      clock.advance(24 * 60 * 60_000);
      const credit = await creditSale();
      await c.payments.create.execute(ana.accountId, { amountMinor: 6_000_000, method: 'NEQUI', saleId: credit.id });

      const summaries = await c.accounts.summaries.execute(ana.accountId);

      expect(summaries.map((summary) => summary.saleId)).toEqual([credit.id, paid.id]);
      expect(summaries[0]).toMatchObject({
        kind: 'sale',
        customerName: 'Ana Pérez',
        date: credit.createdAt,
        currency: 'COP',
        products: [{ name: 'Jean', unitPrice: 8_000_000, quantity: 2, subtotal: 16_000_000 }],
        productsTotal: 16_000_000,
        payments: [{ amount: 6_000_000 }],
        paymentsTotal: 6_000_000,
        debt: 10_000_000,
        balance: 10_000_000,
      });
      // Lo pagado de contado cuenta como pago: la compra queda al día
      expect(summaries[1]).toMatchObject({ productsTotal: 5_000_000, paymentsTotal: 5_000_000, debt: 0, balance: 0 });
    });

    test('una cuenta que no existe da 404', async () => {
      await expect(c.accounts.summaries.execute('nada')).rejects.toThrow(NotFoundError);
    });
  });
});
