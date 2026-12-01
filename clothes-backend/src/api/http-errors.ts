import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { DomainError, ExternalServiceError, ValidationError, type FieldErrors } from '@/domain/shared/errors';

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    fieldErrors?: FieldErrors;
  };
}

/** El cuerpo de la petición no se pudo leer (JSON roto) */
export class BadRequestError extends DomainError {
  readonly code = 'BAD_REQUEST';
}

/** El cuerpo no viene como JSON. Exigirlo obliga a un preflight CORS: defensa contra CSRF. */
export class UnsupportedMediaTypeError extends DomainError {
  readonly code = 'UNSUPPORTED_MEDIA_TYPE';
}

const STATUS_BY_CODE: Record<string, ContentfulStatusCode> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  // Restricciones que ningún caso de uso tradujo
  DUPLICATE_KEY: 409,
  FOREIGN_KEY: 409,
  UNSUPPORTED_MEDIA_TYPE: 415,
  VALIDATION: 422,
  TOO_MANY_REQUESTS: 429,
  EXTERNAL_SERVICE: 502,
};

export function errorResponse(c: Context, error: unknown) {
  if (error instanceof DomainError) {
    // La causa (p. ej. el error de SMTP) es para el registro, no para el cliente.
    if (error instanceof ExternalServiceError) console.error(error.cause ?? error);

    const body: ErrorBody = { error: { code: error.code, message: error.message } };
    if (error instanceof ValidationError) body.error.fieldErrors = error.fieldErrors;
    return c.json(body, STATUS_BY_CODE[error.code] ?? 500);
  }

  console.error(error);
  return c.json<ErrorBody>(
    { error: { code: 'INTERNAL', message: 'Error interno del servidor.' } },
    500,
  );
}
