import { Database } from 'bun:sqlite';

/**
 * Abre la base con la configuración que el resto del código asume:
 * llaves foráneas activas, WAL para lecturas concurrentes y espera ante bloqueos.
 *
 * `strict: true` permite enlazar parámetros sin prefijo (`{ id }` para `$id`) y
 * falla si falta alguno, en vez de enlazar `NULL` en silencio.
 */
export function openDatabase(path: string): Database {
  const db = new Database(path, { create: true, strict: true });

  db.run('PRAGMA foreign_keys = ON');
  db.run('PRAGMA busy_timeout = 5000');
  if (path !== ':memory:') db.run('PRAGMA journal_mode = WAL');

  return db;
}
