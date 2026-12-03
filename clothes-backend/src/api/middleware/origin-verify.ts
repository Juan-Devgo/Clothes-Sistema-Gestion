import type { MiddlewareHandler } from 'hono';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { ErrorBody } from '../http-errors';

export interface OriginVerifyConfig {
  /** Nombre de la cabecera que agrega CloudFront (en minúsculas) */
  header: string;
  /** Su valor secreto */
  secret: string;
}

/** Huella de largo fijo: la comparación no revela el largo del secreto */
const fingerprint = (value: string) => createHash('sha256').update(value).digest();

/**
 * Rechaza (403) toda petición que no traiga la cabecera secreta de CloudFront:
 * la URL de la función Lambda es pública y sin esto se saltaría la
 * distribución (y su filtro de IP). Compara en tiempo constante.
 */
export function originVerify({ header, secret }: OriginVerifyConfig): MiddlewareHandler {
  const expected = fingerprint(secret);

  return async (c, next) => {
    const given = c.req.header(header);
    if (given === undefined || !timingSafeEqual(fingerprint(given), expected)) {
      return c.json<ErrorBody>({ error: { code: 'FORBIDDEN', message: 'Acceso no permitido.' } }, 403);
    }
    await next();
  };
}
