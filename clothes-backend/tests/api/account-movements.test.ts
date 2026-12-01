import { beforeEach, describe, expect, test } from 'bun:test';
import { dataOf, json, signedInRequester, type Requester } from '../support/test-app';

let request: Requester;
let accountId: string;
let jean: string;
let sale: { id: string; details: { id: string }[] };

beforeEach(async () => {
  request = await signedInRequester('x');
  const customer = await dataOf<{ id: string; account: { id: string } }>(
    await request('/api/customers', json('POST', { firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' })),
  );
  accountId = customer.account.id;
  jean = (await dataOf<{ id: string }>(await request('/api/products', json('POST', { name: 'Jean', priceMinor: 8_000_000 })))).id;
  sale = await dataOf(
    await request(
      '/api/sales',
      json('POST', { customerId: customer.id, method: 'CASH', items: [{ productId: jean, quantity: 2, state: 'CREDIT' }] }),
    ),
  );
});

describe('movimientos de cuenta por HTTP', () => {
  test('abonos: crear, listar, editar y borrar', async () => {
    const created = await request(`/api/accounts/${accountId}/payments`, json('POST', { amountMinor: 6_000_000, method: 'NEQUI', saleId: sale.id }));
    expect(created.status).toBe(201);
    const payment = await dataOf<{ id: string }>(created);

    expect(await dataOf(await request(`/api/accounts/${accountId}/payments`))).toEqual([payment]);
    expect(await dataOf(await request(`/api/payments/${payment.id}`, json('PATCH', { amountMinor: 7_000_000 })))).toMatchObject({
      amountMinor: 7_000_000,
    });

    const over = await request(`/api/payments/${payment.id}`, json('PATCH', { amountMinor: 99_000_000 }));
    expect(over.status).toBe(422);

    expect((await request(`/api/payments/${payment.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await request(`/api/payments/${payment.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  test('productos de la cuenta y unidades pagadas', async () => {
    await request(`/api/accounts/${accountId}/payments`, json('POST', { amountMinor: 8_000_000, method: 'CASH', saleId: sale.id }));
    const marked = await request(`/api/details/${sale.details[0]!.id}/paid-units`, json('PUT', { paidQuantity: 1 }));
    expect(await dataOf(marked)).toMatchObject({ applied: 1, message: '1 de 2 unidades de Jean quedan pagadas.' });

    const added = await request(
      `/api/accounts/${accountId}/products`,
      json('POST', { saleId: sale.id, items: [{ productId: jean, quantity: 1, state: 'SEPARATE' }] }),
    );
    expect(added.status).toBe(201);
    const [detail] = await dataOf<{ id: string }[]>(added);
    expect((await dataOf<unknown[]>(await request(`/api/accounts/${accountId}/products`))).length).toBe(2);

    expect((await request(`/api/details/${detail!.id}`, { method: 'DELETE' })).status).toBe(204);
    const bad = await request(`/api/details/${detail!.id}/paid-units`, json('PUT', { paidQuantity: '1' }));
    expect(await bad.json()).toMatchObject({ error: { fieldErrors: { paidQuantity: ['Debe ser un número'] } } });
  });

  test('editar la venta y anexar notas', async () => {
    const updated = await request(`/api/sales/${sale.id}`, json('PATCH', { method: 'NEQUI', description: 'Ajustada' }));
    expect(await dataOf(updated)).toMatchObject({ method: 'NEQUI', description: 'Ajustada', productsCount: 1 });

    const noted = await request(`/api/sales/${sale.id}/notes`, json('POST', { description: 'Viene el viernes' }));
    expect(await dataOf(noted)).toMatchObject({ description: 'Ajustada\nActualización del 1 jul 2026:\nViene el viernes' });

    expect((await request('/api/sales/nope', json('PATCH', { method: 'CASH' }))).status).toBe(404);
  });
});

describe('resúmenes por HTTP', () => {
  test('GET /accounts/:id/summaries devuelve el resumen de cada compra', async () => {
    const summaries = await dataOf<{ saleId: string; debt: number; products: { name: string }[] }[]>(
      await request(`/api/accounts/${accountId}/summaries`),
    );
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ saleId: sale.id, debt: 16_000_000, products: [{ name: 'Jean' }] });
    expect((await request('/api/accounts/nada/summaries')).status).toBe(404);
  });
});
