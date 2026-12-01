import { describe, expect, mock, test } from 'bun:test';
import { ApiError } from '@/lib/api/client';
import { createQueryClient } from '@/lib/query-client';

describe('createQueryClient', () => {
  test('una mutación fallida avisa con el mensaje de la API', async () => {
    const notifyError = mock((_message: string) => {});
    const client = createQueryClient({ notifyError });

    await client
      .getMutationCache()
      .build(client, {
        mutationFn: () => Promise.reject(new ApiError(409, 'CONFLICT', 'Ya existe una ubicación con ese código.')),
      })
      .execute(undefined)
      .catch(() => {});

    expect(notifyError).toHaveBeenCalledWith('Ya existe una ubicación con ese código.');
  });

  test('un error que no es de la API da un mensaje genérico', async () => {
    const notifyError = mock((_message: string) => {});
    const client = createQueryClient({ notifyError });

    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(new Error('boom')) })
      .execute(undefined)
      .catch(() => {});

    expect(notifyError).toHaveBeenCalledWith('Ocurrió un error inesperado.');
  });

  test('las mutaciones con meta.silentError no avisan (el formulario muestra el error)', async () => {
    const notifyError = mock((_message: string) => {});
    const client = createQueryClient({ notifyError });

    await client
      .getMutationCache()
      .build(client, {
        mutationFn: () => Promise.reject(new ApiError(422, 'VALIDATION', 'Error de validación.')),
        meta: { silentError: true },
      })
      .execute(undefined)
      .catch(() => {});

    expect(notifyError).not.toHaveBeenCalled();
  });

  test('no reintenta errores 4xx', () => {
    const client = createQueryClient({ notifyError: () => {} });
    const retry = client.getDefaultOptions().queries?.retry as (count: number, error: unknown) => boolean;

    expect(retry(0, new ApiError(404, 'NOT_FOUND', 'No existe.'))).toBe(false);
    expect(retry(0, new ApiError(0, 'NETWORK', 'Sin conexión.'))).toBe(true);
    expect(retry(1, new ApiError(500, 'INTERNAL', 'Error.'))).toBe(false);
  });
});

describe('sesión vencida', () => {
  const expired = () => Promise.reject(new ApiError(401, 'UNAUTHORIZED', 'No hay sesión activa.'));

  test('una consulta o mutación con 401 avisa con onUnauthorized', async () => {
    const onUnauthorized = mock(() => {});
    const client = createQueryClient({ notifyError: () => {}, onUnauthorized });

    await client.fetchQuery({ queryKey: ['x'], queryFn: expired }).catch(() => {});
    await client.getMutationCache().build(client, { mutationFn: expired }).execute(undefined).catch(() => {});

    expect(onUnauthorized).toHaveBeenCalledTimes(2);
  });

  test('otros errores no', async () => {
    const onUnauthorized = mock(() => {});
    const client = createQueryClient({ notifyError: () => {}, onUnauthorized });

    await client
      .fetchQuery({ queryKey: ['x'], queryFn: () => Promise.reject(new ApiError(404, 'NOT_FOUND', 'No.')), retry: false })
      .catch(() => {});

    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
