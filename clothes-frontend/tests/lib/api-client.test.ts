import { afterEach, describe, expect, mock, test } from 'bun:test';
import { ApiError, api, buildUrl } from '@/lib/api/client';

const realFetch = globalThis.fetch;

function stubFetch(handler: (request: Request) => Response | Promise<Response>) {
  const fn = mock((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(handler(new Request(new URL(String(input), 'http://localhost'), init))),
  );
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('buildUrl', () => {
  test('antepone /api y omite los parámetros vacíos', () => {
    expect(buildUrl('/locations', { page: 2, search: '', sort: undefined, dir: null })).toBe(
      '/api/locations?page=2',
    );
  });

  test('las listas van separadas por comas', () => {
    expect(buildUrl('/customers', { fields: ['name', 'phone'] })).toBe(
      '/api/customers?fields=name%2Cphone',
    );
  });

  test('sin parámetros no agrega "?"', () => {
    expect(buildUrl('/locations')).toBe('/api/locations');
  });
});

describe('api', () => {
  test('GET devuelve el JSON', async () => {
    const fetchMock = stubFetch(() => Response.json({ data: [{ id: '1' }] }));

    await expect(api.get('/locations')).resolves.toEqual({ data: [{ id: '1' }] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('POST manda el cuerpo como JSON', async () => {
    let seen: { method: string; type: string | null; body: unknown } | undefined;
    stubFetch(async (request) => {
      seen = {
        method: request.method,
        type: request.headers.get('content-type'),
        body: await request.json(),
      };
      return Response.json({ data: { id: '1' } }, { status: 201 });
    });

    await api.post('/locations', { name: 'AXM' });

    expect(seen).toEqual({ method: 'POST', type: 'application/json', body: { name: 'AXM' } });
  });

  test('204 devuelve undefined', async () => {
    stubFetch(() => new Response(null, { status: 204 }));

    await expect(api.delete('/locations/1')).resolves.toBeUndefined();
  });

  test('un error de la API se convierte en ApiError con código y errores por campo', async () => {
    stubFetch(() =>
      Response.json(
        {
          error: {
            code: 'VALIDATION',
            message: 'Error de validación.',
            fieldErrors: { name: ['El código es obligatorio'] },
          },
        },
        { status: 422 },
      ),
    );

    const error = await api.post('/locations', {}).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: 'VALIDATION',
      message: 'Error de validación.',
      fieldErrors: { name: ['El código es obligatorio'] },
    });
  });

  test('una respuesta de error que no es JSON da un mensaje genérico', async () => {
    stubFetch(() => new Response('<html>Bad Gateway</html>', { status: 502 }));

    const error = await api.get('/locations').catch((e: unknown) => e);

    expect(error).toMatchObject({
      status: 502,
      code: 'HTTP_502',
      message: 'Error inesperado del servidor.',
    });
  });

  test('si no hay conexión lanza ApiError NETWORK', async () => {
    globalThis.fetch = mock(() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch;

    const error = await api.get('/locations').catch((e: unknown) => e);

    expect(error).toMatchObject({
      status: 0,
      code: 'NETWORK',
      message: 'No se pudo conectar con el servidor.',
    });
  });

  test('una petición cancelada propaga el AbortError', async () => {
    globalThis.fetch = mock(() =>
      Promise.reject(new DOMException('Aborted', 'AbortError')),
    ) as unknown as typeof fetch;

    const error = await api.get('/locations').catch((e: unknown) => e);

    expect(error).not.toBeInstanceOf(ApiError);
    expect((error as Error).name).toBe('AbortError');
  });
});
