import type { Migration } from '../shared/migration';
import { POSTGRES_MIGRATIONS } from './migrations';
import type { PostgresDatabase } from './postgres-database';

export type { Migration } from '../shared/migration';

/** Línea que separa las sentencias de un archivo de migración */
const SEPARATOR = /^--\s*statement\s*$/;

/** Mismo número para todos los procesos: dos que migran a la vez se turnan */
const LOCK_KEY = 'clothes:schema_migrations';

/** Línea vacía o de comentario */
function isComment(line: string): boolean {
  const trimmed = line.trim();
  return trimmed === '' || trimmed.startsWith('--');
}

/** La sentencia sin los comentarios que la siguen (los de la próxima) ni su `;` final */
function statementText(lines: string[]): string {
  let end = lines.length;
  while (end > 0 && isComment(lines[end - 1] ?? '')) end -= 1;
  return lines.slice(0, end).join('\n').trim().replace(/;$/, '');
}

/**
 * Parte un archivo en sentencias por las líneas `-- statement`: la Data API
 * ejecuta una por llamada y partir por `;` rompería los textos que lo llevan.
 * Lo que va antes de la primera línea (el encabezado) debe ser solo comentarios.
 */
export function splitStatements(sql: string): string[] {
  const chunks: string[][] = [[]];
  for (const line of sql.split(/\r?\n/)) {
    if (SEPARATOR.test(line.trim())) chunks.push([]);
    else chunks.at(-1)?.push(line);
  }

  const [header = [], ...statements] = chunks;
  if (!header.every(isComment)) throw new Error('El SQL antes de la primera línea `-- statement` no se ejecutaría');

  return statements.map(statementText).filter((statement) => statement !== '');
}

/**
 * Aplica en orden las migraciones (por defecto, las de `migrations/`,
 * incrustadas en el código) que todavía no se aplicaron. Cada una corre
 * en su propia transacción, sentencia por sentencia: si falla, no queda a
 * medias. Un candado de la transacción evita que dos procesos (dos Lambdas que
 * arrancan a la vez) apliquen la misma.
 *
 * Devuelve los nombres de las migraciones aplicadas en esta llamada.
 */
export async function migratePostgres(
  db: PostgresDatabase,
  migrations: readonly Migration[] = POSTGRES_MIGRATIONS,
): Promise<string[]> {
  await db.run(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name       TEXT COLLATE "C" PRIMARY KEY,
       applied_at TEXT COLLATE "C" NOT NULL
     )`,
  );

  const applied: string[] = [];
  for (const migration of migrations) {
    const statements = splitStatements(migration.sql);
    const ran = await db.transaction(async () => {
      await db.all('SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(:key))) AS lock', { key: LOCK_KEY });
      const done = await db.get('SELECT 1 AS done FROM schema_migrations WHERE name = :name', { name: migration.name });
      if (done) return false;

      for (const statement of statements) await db.run(statement);
      await db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (:name, :applied_at)', {
        name: migration.name,
        applied_at: new Date().toISOString(),
      });
      return true;
    });
    if (ran) applied.push(migration.name);
  }
  return applied;
}
