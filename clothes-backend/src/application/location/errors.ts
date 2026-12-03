import { ConflictError, DuplicateKeyError, NotFoundError } from '@/domain/shared/errors';

export const locationNotFound = () => new NotFoundError('La ubicación no existe.');

/** Traduce un choque de unicidad al mensaje que ve el usuario */
export async function withLocationConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DuplicateKeyError) {
      throw new ConflictError('Ya existe una ubicación con ese código o nombre.');
    }
    throw error;
  }
}
