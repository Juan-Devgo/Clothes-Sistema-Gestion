import * as z from 'zod';
import { ValidationError } from './errors';

/**
 * Valida con un esquema de zod y traduce el fallo a `ValidationError`.
 *
 * zod se usa aquí como librería pura de reglas: no toca red ni disco, así que
 * no ata el dominio a ninguna infraestructura.
 */
export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const errors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = fieldKey(issue.path);
    (errors[key] ??= []).push(issue.message);
  }

  throw new ValidationError(errors);
}

/**
 * Clave del error: `name`, o `rows.2.phone` dentro de una lista de objetos. Un
 * índice final se descarta (`fields.0` → `fields`): el error es de la lista.
 * Sin ruta, el error es del formulario entero (`_`).
 */
function fieldKey(path: readonly PropertyKey[]): string {
  const segments = path.map(String);
  while (segments.length > 0 && typeof path[segments.length - 1] === 'number') segments.pop();
  return segments.join('.') || '_';
}
