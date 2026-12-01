import { ConflictError, DuplicateKeyError, NotFoundError } from '@/domain/shared/errors';

export const locationNotFound = () => new NotFoundError('La ubicación no existe.');

/** Traduce un choque de unicidad al mensaje que ve el usuario */
export function withLocationConflicts<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof DuplicateKeyError) {
      throw new ConflictError('Ya existe una ubicación con ese código o nombre.');
    }
    throw error;
  }
}
