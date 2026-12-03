import {
  ConflictError,
  DuplicateKeyError,
  ForeignKeyError,
  ValidationError,
  type DomainError,
} from '@/domain/shared/errors';

/** Traduce un error de persistencia al que ve el usuario; el resto pasa igual */
export type ErrorTranslator = (error: unknown) => unknown;

/**
 * Corre el trabajo y traduce lo que lance. Espera el resultado dentro del
 * `try`: sin `await`, el rechazo de una promesa no pasaría por el `catch`.
 */
export async function guarded<T>(
  work: () => Promise<T> | T,
  translate: ErrorTranslator = (error) => error,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw translate(error);
  }
}

/**
 * Errores al guardar: un valor único repetido es conflicto; una referencia
 * rota es error del campo que la lleva (o el error que se indique).
 */
export function saveErrors(messages: {
  duplicate: string;
  reference?: Record<string, string> | (() => DomainError);
}): ErrorTranslator {
  return (error) => {
    if (error instanceof DuplicateKeyError) return new ConflictError(messages.duplicate);
    if (error instanceof ForeignKeyError && messages.reference) {
      const { reference } = messages;
      if (typeof reference === 'function') return reference();
      return new ValidationError(
        Object.fromEntries(Object.entries(reference).map(([field, message]) => [field, [message]])),
      );
    }
    return error;
  };
}

/** Errores al borrar: otro registro depende de este */
export function deleteErrors(inUse: string): ErrorTranslator {
  return (error) => (error instanceof ForeignKeyError ? new ConflictError(inUse) : error);
}
