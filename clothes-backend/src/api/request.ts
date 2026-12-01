import type { Context } from 'hono';
import type * as z from 'zod';
import { parseOrThrow } from '@/domain/shared/validation';
import { BadRequestError, UnsupportedMediaTypeError } from './http-errors';

function isJson(contentType: string | undefined): boolean {
  const mediaType = contentType?.split(';')[0]?.trim().toLowerCase();
  return mediaType === 'application/json';
}

/**
 * Lee el JSON del cuerpo y valida su **forma** (tipos, campos permitidos). Las
 * reglas de negocio (largos, formatos) las aplica el dominio.
 *
 * Exige `Content-Type: application/json`: un formulario de otro sitio no puede
 * enviarlo sin preflight CORS, que esta API no concede.
 */
export async function readJson<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  if (!isJson(c.req.header('content-type'))) {
    throw new UnsupportedMediaTypeError('La petición debe enviarse como JSON (Content-Type: application/json).');
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new BadRequestError('El cuerpo de la petición debe ser JSON válido.');
  }
  return parseOrThrow(schema, body);
}
