import { beforeEach, describe, expect, test } from 'bun:test';
import { dataOf, json, signedInRequester, type Requester } from '../support/test-app';

let request: Requester;
beforeEach(async () => {
  request = await signedInRequester('x');
});

const ana = { firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' };
const eva = { firstName: 'Eva', lastName: 'Gómez', phone: '+573002222222', email: 'eva@example.com' };
const feria = { name: 'Feria', description: 'Feria anual', validFrom: '2026-05-01', validTo: '2026-05-10' };

const create = async (path: string, body: unknown) => dataOf<{ id: string }>(await request(path, json('POST', body)));

describe('/api/customers', () => {
  test('crear abre la cuenta y el listado busca por nombre completo', async () => {
    const res = await request('/api/customers', json('POST', ana));
    expect(res.status).toBe(201);
    expect(await dataOf(res)).toMatchObject({ firstName: 'Ana', email: null, account: { state: 'FREE' } });

    const list = await request('/api/customers?search=ana%20p%C3%A9rez&sort=birthdate');
    expect(await list.json()).toMatchObject({ total: 1, data: [{ firstName: 'Ana' }] });
  });

  test('importar, exportar, editar y borrar en masa', async () => {
    const imported = await request('/api/customers/import', json('POST', { rows: [ana, eva] }));
    expect(imported.status).toBe(201);
    expect(await dataOf(imported)).toEqual({ created: 2, deleted: 0 });

    const exported = await dataOf<{ id: string; firstName: string }[]>(await request('/api/customers/export'));
    expect(exported.map((c) => c.firstName)).toEqual(['Ana', 'Eva']);
    const ids = exported.map((c) => c.id);

    const one = await dataOf<unknown[]>(await request(`/api/customers/export?ids=${ids[1]}`));
    expect(one).toEqual([expect.objectContaining({ firstName: 'Eva', email: 'eva@example.com' })]);

    const patched = await request('/api/customers/bulk', json('PATCH', { ids, changes: { tastes: 'Azul' } }));
    expect(await dataOf(patched)).toEqual({ updated: 2 });

    const replace = await request('/api/customers/import', json('POST', { rows: [ana], mode: 'replace' }));
    expect(replace.status).toBe(422);
    expect(await replace.json()).toMatchObject({
      error: { fieldErrors: { confirm: ['Para reemplazar, confirme el total actual de registros (2).'] } },
    });

    const deleted = await request('/api/customers/bulk', json('DELETE', { ids }));
    expect(await dataOf(deleted)).toEqual({ deleted: 2 });
  });

  test('filas con errores vuelven con su posición', async () => {
    const res = await request('/api/customers/import', json('POST', { rows: [ana, { ...eva, phone: 3001 }] }));

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: { fieldErrors: { 'rows.1.phone': ['Debe ser texto'] } } });
  });

  test('eventos del cliente', async () => {
    const customer = await create('/api/customers', ana);
    const event = await create('/api/events', feria);

    const linked = await request(`/api/customers/${customer.id}/events`, json('POST', { eventIds: [event.id] }));
    expect(await dataOf(linked)).toEqual({ linked: 1 });
    expect(await dataOf(await request(`/api/customers/${customer.id}/events`))).toEqual([
      expect.objectContaining({ id: event.id, customersCount: 1 }),
    ]);

    const unlinked = await request(`/api/customers/${customer.id}/events/${event.id}`, { method: 'DELETE' });
    expect(unlinked.status).toBe(204);
    expect((await request(`/api/customers/${customer.id}/events/${event.id}`, { method: 'DELETE' })).status).toBe(404);
  });
});

describe('/api/events', () => {
  test('CRUD, vigencia y masivas', async () => {
    const bad = await request('/api/events', json('POST', { ...feria, validTo: '2026-04-01' }));
    expect(bad.status).toBe(422);

    const event = await create('/api/events', feria);
    expect(await dataOf(await request(`/api/events/${event.id}`, json('PATCH', { name: 'Feria 2026' })))).toMatchObject({
      name: 'Feria 2026',
    });

    expect(await dataOf(await request('/api/events/import', json('POST', { rows: [{ ...feria, name: 'Bazar' }] })))).toEqual({
      created: 1,
      deleted: 0,
    });
    const list = await request('/api/events?sort=validFrom&search=bazar');
    expect(await list.json()).toMatchObject({ total: 1, data: [{ name: 'Bazar' }] });

    expect(await dataOf(await request('/api/events/bulk', json('DELETE', { ids: [event.id] })))).toEqual({ deleted: 1 });
    expect((await request(`/api/events/${event.id}`)).status).toBe(404);
  });
});
