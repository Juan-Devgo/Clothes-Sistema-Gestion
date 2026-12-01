import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApiProxy } from '@/server/proxy';

let upstream: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  upstream = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      return Response.json(
        {
          method: request.method,
          path: url.pathname,
          search: url.search,
          cookie: request.headers.get('cookie'),
          body: request.method === 'GET' ? null : await request.text(),
        },
        { status: url.pathname.endsWith('/missing') ? 404 : 200, headers: { 'set-cookie': 'sid=1; HttpOnly' } },
      );
    },
  });
});

afterAll(() => {
  upstream.stop(true);
});

describe('createApiProxy', () => {
  test('reenvía método, ruta, query, cookies y cuerpo al backend', async () => {
    const proxy = createApiProxy(upstream.url.origin);

    const res = await proxy(
      new Request('http://localhost:3000/api/locations?page=2', {
        method: 'POST',
        headers: { cookie: 'sid=abc', 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'AXM' }),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBe('sid=1; HttpOnly');
    expect(await res.json()).toEqual({
      method: 'POST',
      path: '/api/locations',
      search: '?page=2',
      cookie: 'sid=abc',
      body: '{"name":"AXM"}',
    });
  });

  test('respeta el código de estado del backend', async () => {
    const proxy = createApiProxy(upstream.url.origin);

    const res = await proxy(new Request('http://localhost:3000/api/missing'));

    expect(res.status).toBe(404);
  });

  test('si el backend no responde devuelve 502 con el formato de error de la API', async () => {
    const proxy = createApiProxy('http://127.0.0.1:1');

    const res = await proxy(new Request('http://localhost:3000/api/locations'));

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: { code: 'BAD_GATEWAY', message: 'No se pudo conectar con el servidor.' },
    });
  });
});
