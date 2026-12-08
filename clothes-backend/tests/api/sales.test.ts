import { beforeEach, describe, expect, test } from 'bun:test';
import { dataOf, json, signedInRequester, type Requester } from '../support/test-app';

let request: Requester;
let customer: { id: string; account: { id: string } };
let jean: { id: string };

beforeEach(async () => {
  request = await signedInRequester('x');
  customer = await dataOf(
    await request('/api/customers', json('POST', { firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' })),
  );
  jean = await dataOf(await request('/api/products', json('POST', { name: 'Jean', priceMinor: 8_000_000, stock: 2 })));
});

const credit = (extra: Record<string, unknown> = {}) => ({
  customerId: customer.id,
  method: 'CASH',
  items: [{ productId: jean.id, quantity: 2, state: 'CREDIT' }],
  ...extra,
});

describe('/api/sales', () => {
  test('crear, leer, listar y borrar con su cuenta', async () => {
    const created = await request('/api/sales', json('POST', credit({ firstPayment: { amountMinor: 6_000_000, method: 'NEQUI' } })));
    expect(created.status).toBe(201);
    const body = (await created.json()) as { data: { id: string } };
    expect(body).toMatchObject({
      data: { state: 'CREDIT', totalMinor: 16_000_000, paidMinor: 6_000_000 },
      mergedIntoSaleId: null,
      mergedCount: 0,
    });
    const id = body.data.id as string;

    expect(await dataOf(await request(`/api/sales/${id}`))).toMatchObject({
      details: [{ productName: 'Jean', quantity: 2 }],
      payments: [{ method: 'NEQUI' }],
      ledger: { balance: 10_000_000 },
    });
    expect(await (await request('/api/sales?search=ana&sort=createdAt&dir=desc')).json()).toMatchObject({
      total: 1,
      data: [{ id, paymentsCount: 1 }],
    });

    expect(await dataOf(await request(`/api/accounts/${customer.account.id}`))).toMatchObject({ balance: 10_000_000 });
    expect(await dataOf(await request(`/api/customers/${customer.id}/account`))).toMatchObject({ state: 'CREDIT' });
    expect(await dataOf(await request(`/api/customers/${customer.id}/sales`))).toMatchObject([{ id, totalMinor: 16_000_000 }]);

    expect((await request(`/api/sales/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await request(`/api/sales/${id}`)).status).toBe(404);
    expect(await dataOf(await request(`/api/accounts/${customer.account.id}`))).toMatchObject({ state: 'FREE' });
  });

  test('catálogos de métodos de pago y estados', async () => {
    const methods = await dataOf<{ code: string; label: string }[]>(await request('/api/sales/methods'));
    expect(methods.map((method) => method.code)).toEqual(['CASH', 'ADDI', 'DAVIPLATA', 'NEQUI', 'SISTECREDITO']);
    expect(methods[0]).toMatchObject({ label: 'Efectivo' });
    const states = await dataOf<{ code: string }[]>(await request('/api/sales/states'));
    expect(states.map((state) => state.code)).toEqual(['PAID', 'CREDIT', 'SEPARATE', 'COMBINED']);
  });

  test('el método es opcional si nada se pagó de contado, y se puede quitar', async () => {
    const created = await request('/api/sales', json('POST', credit({ method: null })));
    expect(created.status).toBe(201);
    const { id } = await dataOf<{ id: string }>(created);

    const withMethod = await request(`/api/sales/${id}`, json('PATCH', { method: 'NEQUI' }));
    expect(await dataOf(withMethod)).toMatchObject({ method: 'NEQUI' });
    expect(await dataOf(await request(`/api/sales/${id}`, json('PATCH', { method: null })))).toMatchObject({ method: null });

    const paid = await request('/api/sales', json('POST', credit({ method: null, items: [{ productId: jean.id, quantity: 1 }] })));
    expect(paid.status).toBe(422);
    expect(await paid.json()).toMatchObject({ error: { fieldErrors: { method: ['El método de pago es requerido'] } } });
  });

  test('forma del cuerpo y errores del dominio', async () => {
    const shape = await request('/api/sales', json('POST', credit({ items: [{ productId: jean.id, quantity: '2' }] })));
    expect(shape.status).toBe(422);
    expect(await shape.json()).toMatchObject({ error: { fieldErrors: { 'items.0.quantity': ['Debe ser un número'] } } });

    const over = await request('/api/sales', json('POST', credit({ firstPayment: { amountMinor: 99_000_000, method: 'CASH' } })));
    expect(over.status).toBe(422);

    const bulk = await request('/api/sales/bulk', json('DELETE', { ids: ['nope'] }));
    expect(await dataOf(bulk)).toEqual({ deleted: 0 });
    expect(await dataOf(await request('/api/sales/export'))).toEqual([]);
  });
});
