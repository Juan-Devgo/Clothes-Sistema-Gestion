import type { Database } from 'bun:sqlite';
import type { Migration } from '../shared/migration';
import { SQLITE_MIGRATIONS } from './migrations';

/**
 * Aplica en orden las migraciones (por defecto, las de `migrations/`,
 * incrustadas en el código) que todavía no se aplicaron. Cada una corre en su
 * propia transacción: si falla, no queda a medias.
 *
 * Devuelve los nombres de las migraciones aplicadas en esta llamada.
 */
export function migrate(db: Database, migrations: readonly Migration[] = SQLITE_MIGRATIONS): string[] {
  db.run(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    ) STRICT
  `);

  const applied = new Set(
    db
      .query<{ name: string }, []>('SELECT name FROM schema_migrations')
      .all()
      .map((row) => row.name),
  );

  const pending = migrations.filter((migration) => !applied.has(migration.name));

  for (const migration of pending) {
    db.transaction(() => {
      db.run(migration.sql);
      db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', [
        migration.name,
        new Date().toISOString(),
      ]);
    })();
  }

  return pending.map((migration) => migration.name);
}
