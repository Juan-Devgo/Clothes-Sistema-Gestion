import type { Database } from 'bun:sqlite';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';

/** SQLite en memoria ya migrada, para lo que es propio de SQLite (importador, PRAGMA) */
export function memoryDb(): Database {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}
