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
  if (pending.length === 0) return [];

  // Reconstruir una tabla (crear, copiar, borrar, renombrar) con las llaves
  // activas haría que el DROP borrara en cascada las filas que la apuntan. El
  // PRAGMA no cambia dentro de una transacción: se apaga antes y cada migración
  // comprueba las llaves antes de confirmar.
  const foreignKeys = db.query<{ foreign_keys: number }, []>('PRAGMA foreign_keys').get()?.foreign_keys === 1;
  if (foreignKeys) db.run('PRAGMA foreign_keys = OFF');

  try {
    for (const migration of pending) {
      db.transaction(() => {
        db.run(migration.sql);
        assertForeignKeys(db, migration.name);
        db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', [
          migration.name,
          new Date().toISOString(),
        ]);
      })();
    }
  } finally {
    if (foreignKeys) db.run('PRAGMA foreign_keys = ON');
  }

  return pending.map((migration) => migration.name);
}

/** Falla (y deshace la migración) si alguna fila quedó apuntando a algo que no existe */
function assertForeignKeys(db: Database, migration: string): void {
  const broken = db.query<{ table: string }, []>('PRAGMA foreign_key_check').all();
  if (broken.length > 0) {
    const tables = [...new Set(broken.map((row) => row.table))].join(', ');
    throw new Error(`La migración ${migration} deja llaves foráneas rotas en: ${tables}`);
  }
}
