import { describe, expect, test } from 'bun:test';
import { BunSqlClient } from '@/infrastructure/persistence/postgres/client/bun-sql-client';
import { createPostgresPersistence } from '@/infrastructure/persistence/postgres/create-postgres-persistence';
import { splitStatements } from '@/infrastructure/persistence/postgres/migrator';
import { POSTGRES_MIGRATIONS } from '@/infrastructure/persistence/postgres/migrations';
import { describeOnEngine, POSTGRES_ENGINE, useTestDatabase } from '../../support/engines';
import { FixedClock } from '../../support/fakes';

describe('partir una migración de Postgres en sentencias', () => {
  test('una por línea `-- statement`, sin el `;` final ni los comentarios que la siguen', () => {
    const sql = [
      '-- Encabezado: solo comentarios',
      '',
      '-- statement',
      'CREATE TABLE a (',
      "  nota TEXT DEFAULT 'uno; dos'",
      ');',
      '',
      '-- comentario de la siguiente',
      '--statement',
      "INSERT INTO a (nota) VALUES ('x');",
      '   -- statement   ',
      '-- statement',
    ].join('\r\n');

    expect(splitStatements(sql)).toEqual(["CREATE TABLE a (\n  nota TEXT DEFAULT 'uno; dos'\n)", "INSERT INTO a (nota) VALUES ('x')"]);
  });

  test('el SQL antes del primer separador es un error: no se ejecutaría', () => {
    expect(() => splitStatements('CREATE TABLE a (x TEXT);\n-- statement\nSELECT 1')).toThrow('no se ejecutaría');
  });

  test('las migraciones del repositorio se parten sin perder sentencias', () => {
    expect(POSTGRES_MIGRATIONS.map((migration) => migration.name)).toEqual(['0001_init.sql']);

    const [init] = POSTGRES_MIGRATIONS;
    const separators = init!.sql.split('\n').filter((line) => /^--\s*statement\s*$/.test(line.trim())).length;
    const statements = splitStatements(init!.sql);
    expect(statements).toHaveLength(separators);
    for (const statement of statements) expect(statement).toMatch(/^(CREATE|INSERT) /);
  });
});

describeOnEngine(POSTGRES_ENGINE, 'migraciones contra el servidor', (engine) => {
  const db = useTestDatabase(engine);

  test('crea todas las tablas y una segunda pasada no aplica nada', async () => {
    const tables = await db().query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables
        WHERE table_schema = current_schema() ORDER BY table_name`,
    );
    // Las 21 de `0001_init.sql` más la de control
    expect(tables.map((table) => table.name)).toContain('schema_migrations');
    expect(tables).toHaveLength(22);
    expect(await db().persistence.migrate()).toEqual([]);
  });

  test('una migración que falla no deja nada a medias', async () => {
    const url = Bun.env.POSTGRES_TEST_URL ?? '';
    const [{ schema } = { schema: '' }] = await db().query<{ schema: string }>('SELECT current_schema() AS schema');
    const client = new BunSqlClient({ url, searchPath: schema, max: 1 });
    const broken = createPostgresPersistence({
      client,
      clock: new FixedClock(),
      migrations: [{ name: '9999_rota.sql', sql: '-- statement\nCREATE TABLE rota (x TEXT)\n-- statement\nSELECT nada FROM no_existe' }],
    });
    try {
      await expect(broken.migrate()).rejects.toThrow();
      expect(await db().query("SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'rota'")).toEqual([]);
      expect(await db().query("SELECT 1 FROM schema_migrations WHERE name = '9999_rota.sql'")).toEqual([]);
    } finally {
      await broken.close();
    }
  });
});
