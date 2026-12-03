import { DuplicateKeyError, ForeignKeyError } from '@/domain/shared/errors';

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';

/** Excepciones de la Data API que traen el error de Postgres en el mensaje */
const DATA_API_ERRORS = new Set(['DatabaseErrorException', 'BadRequestException']);

/** Lo que importa de un error de Postgres, venga de `Bun.sql` o de la Data API */
interface PostgresFailure {
  sqlState?: string;
  constraint?: string;
  message: string;
}

/** `Bun.sql`: `SQL.PostgresError` con el SQLSTATE en `errno` y la restricción en `constraint` */
function fromBunSql(error: Error): PostgresFailure | null {
  const { errno, constraint } = error as Error & { errno?: unknown; constraint?: unknown };
  if (error.name !== 'PostgresError' || typeof errno !== 'string') return null;
  return { sqlState: errno, constraint: typeof constraint === 'string' ? constraint : undefined, message: error.message };
}

/**
 * Data API: el texto de Postgres va en el mensaje, p. ej.
 * `ERROR: duplicate key value violates unique constraint "users.email" … SQLState: 23505`.
 * El SQLSTATE no siempre viene: entonces decide el texto.
 */
function fromDataApi(error: Error): PostgresFailure | null {
  if (!DATA_API_ERRORS.has(error.name)) return null;
  return {
    sqlState: /SQL ?State:\s*([0-9A-Z]{5})/i.exec(error.message)?.[1],
    constraint: /constraint "([^"]+)"/.exec(error.message)?.[1],
    message: error.message,
  };
}

/**
 * Campos de una restricción única. Las del esquema se llaman `tabla.col1,col2`
 * (como el mensaje de SQLite), así el error dice los mismos campos en los dos
 * motores aunque el mensaje no traiga el detalle.
 */
export function constraintFields(constraint: string | undefined): string[] {
  const columns = constraint?.split('.')[1];
  if (!columns) return [];
  return columns
    .split(',')
    .map((column) => column.trim())
    .filter(Boolean);
}

function isUnique({ sqlState, message }: PostgresFailure): boolean {
  return sqlState === UNIQUE_VIOLATION || /duplicate key value violates unique constraint/i.test(message);
}

function isForeignKey({ sqlState, message }: PostgresFailure): boolean {
  return sqlState === FOREIGN_KEY_VIOLATION || /violates foreign key constraint/i.test(message);
}

/**
 * Traduce una violación de restricción de Postgres a su error del dominio; lo
 * demás lo devuelve igual:
 * - unicidad (`23505`) → `DuplicateKeyError` con los campos de la restricción
 * - clave foránea (`23503`) → `ForeignKeyError`
 */
export function translatePostgresError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;

  const failure = fromBunSql(error) ?? fromDataApi(error);
  if (!failure) return error;
  if (isUnique(failure)) return new DuplicateKeyError(constraintFields(failure.constraint));
  if (isForeignKey(failure)) return new ForeignKeyError();
  return error;
}
