import { beforeEach, describe, expect, test } from 'bun:test';
import { createTestApp, dataOf, json, signedInRequester, type Requester } from '../support/test-app';

let request: Requester;
beforeEach(async () => {
  request = await signedInRequester('x');
});

const create = async (path: string, body: unknown) => dataOf<{ id: string }>(await request(path, json('POST', body)));

describe('/api/suppliers', () => {
  test('exige sesión', async () => {
    const { app } = createTestApp();
    expect((await app.request('/api/suppliers')).status).toBe(401);
  });

  test('CRUD con respuestas y códigos HTTP', async () => {
    const created = await request('/api/suppliers', json('POST', { name: 'Telas SAS', offeredProducts: 'Telas' }));
    expect(created.status).toBe(201);
    const supplier = await dataOf<{ id: string }>(created);
    expect(supplier).toMatchObject({ name: 'Telas SAS', phone: null, location: null, ordersCount: 0 });

    const patched = await request(`/api/suppliers/${supplier.id}`, json('PATCH', { email: 'VENTAS@telas.co' }));
    expect(await dataOf(patched)).toMatchObject({ email: 'ventas@telas.co' });

    expect(await dataOf(await request(`/api/suppliers/${supplier.id}`))).toMatchObject({ id: supplier.id });
    expect(await dataOf(await request('/api/suppliers/options'))).toEqual([{ id: supplier.id, name: 'Telas SAS' }]);

    expect((await request(`/api/suppliers/${supplier.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await request(`/api/suppliers/${supplier.id}`)).status).toBe(404);
  });

  test('listado paginado con el contrato común', async () => {
    for (const name of ['Alfa', 'Beta', 'Gama']) await create('/api/suppliers', { name, offeredProducts: 'Telas' });

    const res = await request('/api/suppliers?page=2&pageSize=2&sort=name&dir=desc');
    expect(await res.json()).toMatchObject({
      data: [{ name: 'Alfa' }],
      total: 3,
      page: 2,
      pageSize: 2,
      pageCount: 2,
    });

    const bad = await request('/api/suppliers?sort=password');
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({ error: { fieldErrors: { sort: ['No se puede ordenar por ese campo'] } } });
  });

  test('forma inválida, faltantes y conflictos', async () => {
    const missing = await request('/api/suppliers', json('POST', { name: 5 }));
    expect(missing.status).toBe(422);
    expect(await missing.json()).toMatchObject({
      error: { fieldErrors: { name: ['Debe ser texto'], offeredProducts: ['Campo requerido'] } },
    });

    await create('/api/suppliers', { name: 'Telas SAS', offeredProducts: 'Telas' });
    const dup = await request('/api/suppliers', json('POST', { name: 'Telas SAS', offeredProducts: 'Otra' }));
    expect(dup.status).toBe(409);
  });
});

describe('/api/supplies y sus pedidos', () => {
  test('estados, CRUD y pedidos anidados', async () => {
    expect((await dataOf<{ code: string }[]>(await request('/api/supplies/states'))).map((s) => s.code)).toEqual([
      'STOCK',
      'NO_STOCK',
      'RETIRED',
    ]);

    const supply = await create('/api/supplies', { name: 'Hilo', stock: 3, state: 'STOCK' });
    const badStock = await request('/api/supplies', json('POST', { name: 'Aguja', stock: '3', state: 'STOCK' }));
    expect(await badStock.json()).toMatchObject({ error: { fieldErrors: { stock: ['Debe ser un número'] } } });

    const orderRes = await request(`/api/supplies/${supply.id}/orders`, json('POST', { quantity: 4 }));
    expect(orderRes.status).toBe(201);
    const order = await dataOf<{ id: string }>(orderRes);

    const updated = await request(`/api/supplies/${supply.id}/orders/${order.id}`, json('PATCH', { quantity: 7 }));
    expect(await dataOf(updated)).toMatchObject({ quantity: 7, supplyId: supply.id });
    expect(await dataOf(await request(`/api/supplies/${supply.id}/orders`))).toEqual([
      expect.objectContaining({ id: order.id, quantity: 7 }),
    ]);
    expect(await dataOf(await request(`/api/supplies/${supply.id}`))).toMatchObject({ ordersCount: 1 });

    expect((await request(`/api/supplies/${supply.id}/orders/${order.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await request(`/api/supplies/nada/orders`, json('POST', { quantity: 1 }))).status).toBe(404);

    const list = await request('/api/supplies?search=hil&fields=name');
    expect(await list.json()).toMatchObject({ total: 1, data: [{ name: 'Hilo' }] });
  });
});
