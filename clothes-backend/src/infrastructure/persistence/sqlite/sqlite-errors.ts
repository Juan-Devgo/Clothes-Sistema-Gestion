import { SQLiteError } from 'bun:sqlite';
import { DuplicateKeyError, ForeignKeyError } from '@/domain/shared/errors';

/**
 * Ejecuta un trabajo y traduce las violaciones de restricciones de SQLite a
 * errores del dominio:
 * - unicidad (`UNIQUE constraint failed: locations.name`) → `DuplicateKeyError`
 * - clave foránea (`FOREIGN KEY constraint failed`) → `ForeignKeyError`
 */
export function translateConstraintViolation<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof SQLiteError && error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      const columns = error.message.split(':')[1] ?? '';
      const fields = columns
        .split(',')
        .map((column) => column.trim().split('.').pop() ?? '')
        .filter(Boolean);
      throw new DuplicateKeyError(fields);
    }
    if (error instanceof SQLiteError && error.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      throw new ForeignKeyError();
    }
    throw error;
  }
}
