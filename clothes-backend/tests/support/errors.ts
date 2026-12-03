import { ValidationError } from '@/domain/shared/errors';

/** Ejecuta y devuelve los errores por campo del `ValidationError` que debe lanzar */
export function fieldErrorsOf(work: () => unknown) {
  try {
    work();
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('Se esperaba un ValidationError');
}

/** Como `fieldErrorsOf`, para un trabajo asíncrono que debe rechazar con un `ValidationError` */
export async function asyncFieldErrorsOf(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('Se esperaba un ValidationError');
}
