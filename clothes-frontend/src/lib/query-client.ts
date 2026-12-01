import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api/client';

declare module '@tanstack/react-query' {
  interface Register {
    defaultError: unknown;
    mutationMeta: {
      /** El componente muestra el error (p. ej. errores por campo); no lanzar toast */
      silentError?: boolean;
    };
  }
}

const UNEXPECTED = 'Ocurrió un error inesperado.';

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : UNEXPECTED;
}

interface Options {
  /** Cómo avisar el error de una mutación (en la app: `toast.error`) */
  notifyError: (message: string) => void;
  /** La API respondió 401: la sesión venció o se cerró en otro lado */
  onUnauthorized?: () => void;
}

const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

/**
 * - Las mutaciones fallidas avisan con el mensaje de la API, salvo que pidan
 *   `meta.silentError`.
 * - Las consultas no avisan: su error lo pinta la ruta o el componente.
 * - No se reintentan errores 4xx: repetirlos da lo mismo.
 * - Un 401 llama a `onUnauthorized` (la app vuelve a validar la sesión).
 */
export function createQueryClient({ notifyError, onUnauthorized }: Options): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (isUnauthorized(error)) onUnauthorized?.();
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (isUnauthorized(error)) onUnauthorized?.();
        if (mutation.meta?.silentError) return;
        notifyError(errorMessage(error));
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
          return failureCount < 1;
        },
      },
    },
  });
}
