import { beforeEach, describe, expect, test } from 'bun:test';
import { PNG } from '../support/memory-photo-storage';
import { dataOf, json, signedInRequester, type Requester } from '../support/test-app';

let request: Requester;
beforeEach(async () => {
  request = await signedInRequester('x');
});

const create = async (path: string, body: unknown) => dataOf<{ id: string }>(await request(path, json('POST', body)));
const blusa = { name: 'Blusa', priceMinor: 5_000_000, stock: 2, categoryCode: 'CLOTHES' };
const madres = { name: 'Madres', discountType: 'percentage', discountValue: 20, validFrom: '2026-07-01', validTo: '2026-07-31' };

const photo = (body: RequestInit['body'], contentType = 'image/png') => ({
  method: 'PUT',
  headers: { 'Content-Type': contentType },
  body,
});

describe('/api/products', () => {
  test('CRUD, listado, catálogo y retiro', async () => {
    const created = await request('/api/products', json('POST', blusa));
    expect(created.status).toBe(201);
    const product = await dataOf(created);
    expect(product).toMatchObject({ currency: 'COP', state: 'STOCK', category: { label: 'Ropa' } });

    const list = await request('/api/products?search=ropa&fields=category&sort=priceMinor');
    expect(await list.json()).toMatchObject({ total: 1, data: [{ name: 'Blusa' }] });

    expect((await dataOf<unknown[]>(await request('/api/products/categories'))).length).toBe(8);
    expect((await dataOf<unknown[]>(await request('/api/products/subcategories'))).length).toBe(19);

    const retired = await request(`/api/products/${product.id}/retire`, { method: 'POST' });
    expect(await dataOf(retired)).toMatchObject({ state: 'RETIRED' });
    expect(await dataOf(await request(`/api/products/${product.id}/reactivate`, { method: 'POST' }))).toMatchObject({
      state: 'STOCK',
    });

    const bad = await request('/api/products', json('POST', { name: 'Falda', priceMinor: '100' }));
    expect(await bad.json()).toMatchObject({ error: { fieldErrors: { priceMinor: ['Debe ser un número'] } } });

    expect((await request(`/api/products/${product.id}`, { method: 'DELETE' })).status).toBe(204);
  });

  test('opciones con precio del día', async () => {
    const product = await create('/api/products', blusa);
    await create('/api/promos', { ...madres, productIds: [product.id] });

    const options = await dataOf(await request('/api/products/options'));
    expect(options).toEqual([expect.objectContaining({ id: product.id, pricing: expect.objectContaining({ finalPrice: 4_000_000 }) })]);
    const later = await dataOf(await request('/api/products/options?date=2026-08-01'));
    expect(later[0].pricing.promo).toBeNull();
  });

  test('carga, edición y borrado masivos', async () => {
    const imported = await request('/api/products/import', json('POST', { rows: [blusa, { ...blusa, name: 'Falda' }] }));
    expect(await dataOf(imported)).toEqual({ created: 2, deleted: 0 });

    const ids = (await dataOf<{ id: string }[]>(await request('/api/products/export'))).map((p) => p.id);
    expect(await dataOf(await request('/api/products/bulk', json('PATCH', { ids, changes: { stock: 0 } })))).toEqual({
      updated: 2,
    });
    expect(await dataOf(await request('/api/products/bulk', json('DELETE', { ids })))).toEqual({ deleted: 2 });
  });

  test('foto: sube como imagen, se lee con su tipo y se quita', async () => {
    const product = await create('/api/products', blusa);
    const path = `/api/products/${product.id}/photo`;

    expect((await request(path)).status).toBe(404);

    const uploaded = await request(path, photo(PNG));
    expect(uploaded.status).toBe(200);
    expect(await dataOf(uploaded)).toMatchObject({ photoUrl: path });

    const served = await request(path);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);

    expect((await request(path, { method: 'DELETE' })).status).toBe(200);
    expect((await request(path)).status).toBe(404);
  });

  test('foto: rechaza lo que no es imagen y lo que pesa demasiado', async () => {
    const product = await create('/api/products', blusa);
    const path = `/api/products/${product.id}/photo`;

    expect((await request(path, photo(PNG, 'multipart/form-data; boundary=x'))).status).toBe(415);

    const fake = await request(path, photo(new TextEncoder().encode('<svg/>'), 'image/svg+xml'));
    expect(fake.status).toBe(422);
    expect(await fake.json()).toMatchObject({
      error: { fieldErrors: { photo: ['El archivo debe ser una imagen (jpg, png, webp, etc.)'] } },
    });

    const huge = new Uint8Array(4 * 1024 * 1024 + 1);
    huge.set(PNG);
    const tooBig = await request(path, photo(huge));
    expect(tooBig.status).toBe(422);
    expect(await tooBig.json()).toMatchObject({ error: { fieldErrors: { photo: ['La imagen no debe superar los 4MB'] } } });
  });
});

describe('/api/promos', () => {
  test('CRUD y validación', async () => {
    const product = await create('/api/products', blusa);
    const created = await request('/api/promos', json('POST', { ...madres, productIds: [product.id] }));
    expect(created.status).toBe(201);
    const promo = await dataOf(created);
    expect(promo).toMatchObject({ productIds: [product.id], productsCount: 1 });

    const bad = await request('/api/promos', json('POST', { ...madres, validFrom: '2026-06-01' }));
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({
      error: { fieldErrors: { validFrom: ['La fecha de inicio no puede ser anterior a hoy'] } },
    });

    expect(await dataOf(await request(`/api/promos/${promo.id}`, json('PATCH', { discountValue: 30 })))).toMatchObject({
      discountValue: 30,
    });
    const list = await request('/api/promos?search=madr&sort=validFrom');
    expect(await list.json()).toMatchObject({ total: 1 });

    expect(await dataOf(await request('/api/promos/bulk', json('DELETE', { ids: [promo.id] })))).toEqual({ deleted: 1 });
    expect((await request(`/api/promos/${promo.id}`)).status).toBe(404);
  });
});
