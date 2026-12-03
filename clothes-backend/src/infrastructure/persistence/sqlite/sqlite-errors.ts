import { SQLiteError } from 'bun:sqlite';
import { DuplicateKeyError, ForeignKeyError } from '@/domain/shared/errors';

/**
 * Traduce una violación de restricción de SQLite a su error del dominio; lo
 * demás lo devuelve igual:
 * - unicidad (`UNIQUE constraint failed: locations.name`) → `DuplicateKeyError`
 * - clave foránea (`FOREIGN KEY constraint failed`) → `ForeignKeyError`
 */
export function translateSqliteError(error: unknown): unknown {
  if (!(error instanceof SQLiteError)) return error;

  if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
    const columns = error.message.split(':')[1] ?? '';
    const fields = columns
      .split(',')
      .map((column) => column.trim().split('.').pop() ?? '')
      .filter(Boolean);
    return new DuplicateKeyError(fields);
  }
  if (error.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return new ForeignKeyError();
  return error;
}
