import { beforeEach, describe, expect, test } from 'bun:test';
import { createTestApp, signIn } from '../support/test-app';

let cookie: string;
let app: { request: (path: string, init?: RequestInit) => Promise<Response> };

// Todas las peticiones van con la sesión de una usuaria registrada.
beforeEach(async () => {
  const ctx = createTestApp({ idPrefix: 'loc' });
  cookie = await signIn(ctx);
  app = {
    request: (path, init = {}) =>
      Promise.resolve(ctx.app.request(path, { ...init, headers: { ...init.headers, Cookie: cookie } })),
  };
});

const json = (method: string, body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const idOf = async (res: Response) => ((await res.json()) as { data: { id: string } }).data.id;

describe('/api/locations', () => {
  test('POST crea y responde 201', async () => {
    const res = await app.request('/api/locations', json('POST', { name: 'axm', label: 'Armenia' }));

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      data: {
        id: expect.stringMatching(/^loc-\d+$/),
        name: 'AXM',
        label: 'Armenia',
        description: null,
        createdAt: '2026-07-01T15:00:00.000Z',
        updatedAt: '2026-07-01T15:00:00.000Z',
      },
    });
  });

  test('POST con datos inválidos responde 422 con errores por campo', async () => {
    const res = await app.request('/api/locations', json('POST', { name: 'A', label: 'Armenia' }));

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: {
        code: 'VALIDATION',
        message: 'Error de validación.',
        fieldErrors: { name: ['El código es demasiado corto'] },
      },
    });
  });

  test('POST con tipos incorrectos responde 422', async () => {
    const res = await app.request('/api/locations', json('POST', { name: 123, label: 'Armenia' }));

    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { fieldErrors: Record<string, string[]> } };
    expect(Object.keys(body.error.fieldErrors)).toEqual(['name']);
  });

  test('POST con JSON roto responde 400', async () => {
    const res = await app.request('/api/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('BAD_REQUEST');
  });

  test('POST repetido responde 409', async () => {
    await app.request('/api/locations', json('POST', { name: 'AXM', label: 'Armenia' }));
    const res = await app.request('/api/locations', json('POST', { name: 'AXM', label: 'Otra' }));

    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe(
      'Ya existe una ubicación con ese código o nombre.',
    );
  });

  test('GET lista y GET /:id lee', async () => {
    await app.request('/api/locations', json('POST', { name: 'BOG', label: 'Bogotá' }));
    const axm = await idOf(await app.request('/api/locations', json('POST', { name: 'AXM', label: 'Armenia' })));

    const list = (await (await app.request('/api/locations')).json()) as {
      data: { label: string }[];
    };
    expect(list.data.map((l) => l.label)).toEqual(['Armenia', 'Bogotá']);

    const one = await app.request(`/api/locations/${axm}`);
    expect(one.status).toBe(200);
    expect(((await one.json()) as { data: { name: string } }).data.name).toBe('AXM');
  });

  test('GET de una inexistente responde 404', async () => {
    const res = await app.request('/api/locations/nada');

    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe(
      'La ubicación no existe.',
    );
  });

  test('PATCH actualiza y DELETE borra', async () => {
    const id = await idOf(await app.request('/api/locations', json('POST', { name: 'AXM', label: 'Armenia' })));

    const patched = await app.request(`/api/locations/${id}`, json('PATCH', { label: 'Armenia, Q.' }));
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { data: { label: string } }).data.label).toBe('Armenia, Q.');

    const deleted = await app.request(`/api/locations/${id}`, { method: 'DELETE' });
    expect(deleted.status).toBe(204);
    expect((await app.request(`/api/locations/${id}`)).status).toBe(404);
  });

  test('una ruta desconocida responde 404 en JSON', async () => {
    const res = await app.request('/api/nada');
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });
});
