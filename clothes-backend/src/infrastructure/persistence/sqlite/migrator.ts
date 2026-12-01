import type { Database } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS_DIR = join(import.meta.dir, 'migrations');

/**
 * Aplica en orden los `.sql` de `migrations/` que todavía no se aplicaron.
 * Cada archivo corre en su propia transacción: si falla, no queda a medias.
 *
 * Devuelve los nombres de los archivos aplicados en esta llamada.
 */
export function migrate(db: Database, directory = MIGRATIONS_DIR): string[] {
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

  const pending = readdirSync(directory)
    .filter((file) => file.endsWith('.sql') && !applied.has(file))
    // Prefijo numérico de ancho fijo (`0001_`): el orden alfabético es el de aplicación.
    .sort((a, b) => a.localeCompare(b));

  for (const file of pending) {
    const sql = readFileSync(join(directory, file), 'utf8');

    db.transaction(() => {
      db.run(sql);
      db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', [
        file,
        new Date().toISOString(),
      ]);
    })();
  }

  return pending;
}
