/**
 * Cliente HTTP de la API.
 *
 * Todas las rutas van a `/api` en el mismo origen: en desarrollo y producción
 * el servidor del frontend las reenvía al backend (`src/server/proxy.ts`), así
 * la cookie de sesión no cruza sitios y no hace falta CORS.
 */

/** Errores por campo: `{ name: ['El código es obligatorio'] }` */
export type FieldErrors = Record<string, string[]>;

/** Cuerpo de error que devuelve el backend */
export interface ApiErrorBody {
  error: { code: string; message: string; fieldErrors?: FieldErrors };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type QueryValue = string | number | boolean | readonly string[] | null | undefined;
export type Query = Record<string, QueryValue>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
}

export const API_BASE = '/api';

const NETWORK_MESSAGE = 'No se pudo conectar con el servidor.';
const UNEXPECTED_MESSAGE = 'Error inesperado del servidor.';

/** `/locations` + `{ page: 2 }` → `/api/locations?page=2`. Omite vacíos; las listas van con comas. */
export function buildUrl(path: string, query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const search = params.toString();
  return `${API_BASE}${path}${search ? `?${search}` : ''}`;
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  const error = (value as ApiErrorBody | null)?.error;
  return typeof error?.code === 'string' && typeof error.message === 'string';
}

async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  if (isErrorBody(body)) {
    return new ApiError(response.status, body.error.code, body.error.message, body.error.fieldErrors);
  }
  return new ApiError(response.status, `HTTP_${response.status}`, UNEXPECTED_MESSAGE);
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const { body } = options;
  // Un archivo (la foto de un producto) va crudo con su tipo; lo demás, como JSON.
  const isFile = body instanceof Blob;
  let headers: Record<string, string> | undefined;
  if (isFile) headers = { 'Content-Type': body.type || 'application/octet-stream' };
  else if (body !== undefined) headers = { 'Content-Type': 'application/json' };
  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      credentials: 'same-origin',
      headers,
      body: isFile || body === undefined ? body : JSON.stringify(body),
      signal: options.signal,
    });
  } catch (error) {
    // Cancelar (TanStack Query al cambiar de página) no es un fallo de red.
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', NETWORK_MESSAGE);
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

type Options = Omit<RequestOptions, 'body'>;

export const api = {
  get: <T>(path: string, options?: Options) => request<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: Options) => request<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: Options) => request<T>('PUT', path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: Options) => request<T>('PATCH', path, { ...options, body }),
  /** Con `body` para los borrados masivos (`DELETE /bulk { ids }`) */
  delete: <T = void>(path: string, options?: RequestOptions) => request<T>('DELETE', path, options),
};
