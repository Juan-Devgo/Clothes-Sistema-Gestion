import { mock } from 'bun:test';

export interface FakeRequest {
  method: string;
  path: string;
  body: unknown;
  /** Query string: `{ page: '1', search: 'ana' }` */
  query: Record<string, string>;
}

type Handler = (request: FakeRequest) => Response | Promise<Response>;

/**
 * Backend falso para tests de componentes: `routes['POST /auth/login']`.
 * Una ruta sin handler responde 404 con el cuerpo de error de la API.
 */
export function fakeApi(routes: Record<string, Handler>) {
  const calls: FakeRequest[] = [];
  const realFetch = globalThis.fetch;

  const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const path = url.pathname.replace(/^\/api/, '');
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : init?.body ?? undefined;
    const request = { method, path, body, query: Object.fromEntries(url.searchParams) };
    calls.push(request);

    const handler = routes[`${method} ${path}`];
    if (!handler) return apiError(404, 'NOT_FOUND', `Sin handler: ${method} ${path}`);
    return handler(request);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  return {
    calls,
    /** Llamadas a `METHOD /ruta` */
    callsTo: (key: string) => calls.filter((call) => `${call.method} ${call.path}` === key),
    restore: () => {
      globalThis.fetch = realFetch;
    },
  };
}

export function apiError(status: number, code: string, message: string, fieldErrors?: Record<string, string[]>) {
  return Response.json({ error: { code, message, ...(fieldErrors && { fieldErrors }) } }, { status });
}

export const noContent = () => new Response(null, { status: 204 });

/** Respuesta de un listado paginado con todas las filas en una página */
export function page<T>(rows: T[], total = rows.length) {
  return Response.json({ data: rows, total, page: 1, pageSize: 10, pageCount: Math.max(1, Math.ceil(total / 10)) });
}

export const dataResponse = (data: unknown, status = 200) => Response.json({ data }, { status });

export const USER = { id: 'u-1', username: 'Ana María López', email: 'ana@example.com' };

/** Sesión activa: `/auth/me` responde con el usuario */
export const signedIn = { 'GET /auth/me': () => Response.json({ data: USER }) };

/** Sin sesión: `/auth/me` responde 401 */
export const signedOut = { 'GET /auth/me': () => apiError(401, 'UNAUTHORIZED', 'No hay sesión activa.') };
