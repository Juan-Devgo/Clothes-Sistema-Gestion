import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { POSTGRES_MIGRATIONS } from '@/infrastructure/persistence/postgres/migrations';
import { migrationList, type Migration } from '@/infrastructure/persistence/shared/migration';
import { SQLITE_MIGRATIONS } from '@/infrastructure/persistence/sqlite/migrations';

const PERSISTENCE_DIR = join(import.meta.dir, '../../src/infrastructure/persistence');

/** Los `.sql` de la carpeta, en orden alfabético (el de aplicación) */
function sqlFiles(engine: string): string[] {
  return readdirSync(join(PERSISTENCE_DIR, engine, 'migrations'))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));
}

describe.each([
  ['sqlite', SQLITE_MIGRATIONS],
  ['postgres', POSTGRES_MIGRATIONS],
] as const)('migraciones incrustadas de %s', (engine, migrations) => {
  test('registran cada archivo de la carpeta, en orden', () => {
    expect(migrations.map((migration) => migration.name)).toEqual(sqlFiles(engine));
  });

  test('traen el texto de su archivo', async () => {
    for (const migration of migrations) {
      const file = Bun.file(join(PERSISTENCE_DIR, engine, 'migrations', migration.name));
      expect(migration.sql).toBe(await file.text());
    }
  });
});

describe('migrationList', () => {
  const one: Migration = { name: '0001_a.sql', sql: 'SELECT 1' };
  const two: Migration = { name: '0002_b.sql', sql: 'SELECT 2' };

  test('acepta una lista en orden y la congela', () => {
    const list = migrationList([one, two]);
    expect(list.map((migration) => migration.name)).toEqual(['0001_a.sql', '0002_b.sql']);
    expect(Object.isFrozen(list)).toBe(true);
  });

  test('rechaza una lista fuera de orden', () => {
    expect(() => migrationList([two, one])).toThrow('fuera de orden');
  });

  test('rechaza nombres repetidos', () => {
    expect(() => migrationList([one, one])).toThrow('repetidas');
  });
});
