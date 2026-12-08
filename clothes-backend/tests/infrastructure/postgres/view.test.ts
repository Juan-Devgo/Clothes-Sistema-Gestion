import { describe, expect, test } from 'bun:test';
import { parseListQuery, listSpec } from '@/domain/shared/list-query';
import { View } from '@/infrastructure/persistence/postgres/dao/view';
import type { PostgresDatabase } from '@/infrastructure/persistence/postgres/postgres-database';

/** Una base que no consulta nada: guarda el SQL que recibe y devuelve `rows` (y `total` al contar) */
function recordingDb(rows: Record<string, unknown>[] = [], total = 0) {
  const sql: string[] = [];
  const db = {
    get: async (text: string) => {
      sql.push(text);
      return { total };
    },
    all: async (text: string) => {
      sql.push(text);
      return rows;
    },
  };
  return { db: db as unknown as PostgresDatabase, sql };
}

const SPEC = listSpec(['name', 'phone'], ['name']);

function customersView(db: PostgresDatabase) {
  return new View(db, {
    sql: 'SELECT id, name, phone FROM customers',
    search: { name: 'name', phone: 'phone' },
    sort: { name: 'name' },
    defaultOrder: 'name',
  });
}

describe('View de Postgres', () => {
  test('la búsqueda en varios campos no lleva literales con barra (la Data API los lee mal)', async () => {
    const { db, sql } = recordingDb();

    await customersView(db).page(parseListQuery(SPEC, { search: 'ana' }));

    expect(sql.length).toBeGreaterThan(0);
    for (const text of sql) {
      expect(text).toContain('name ILIKE :search OR phone ILIKE :search');
      expect(text).not.toContain('\\');
    }
  });

  test('una página con filas sale en una sola sentencia: el total viene en las filas y no se devuelve', async () => {
    const { db, sql } = recordingDb([
      { id: '1', name: 'Ana', phone: '1', page_total_count: 7 },
      { id: '2', name: 'Bea', phone: '2', page_total_count: 7 },
    ]);

    const page = await customersView(db).page(parseListQuery(SPEC, { search: 'a', pageSize: '2' }));

    expect(sql).toHaveLength(1);
    expect(page).toEqual({
      rows: [
        { id: '1', name: 'Ana', phone: '1' },
        { id: '2', name: 'Bea', phone: '2' },
      ],
      total: 7,
    });
  });

  test('la primera página vacía da total 0 sin contar aparte', async () => {
    const { db, sql } = recordingDb([], 99);

    const page = await customersView(db).page(parseListQuery(SPEC, { search: 'zzz' }));

    expect(sql).toHaveLength(1);
    expect(page).toEqual({ rows: [], total: 0 });
  });

  test('una página más allá del final cuenta aparte para dar el total', async () => {
    const { db, sql } = recordingDb([], 3);

    const page = await customersView(db).page(parseListQuery(SPEC, { page: '5' }));

    expect(sql).toHaveLength(2);
    expect(sql[1]).toStartWith('SELECT COUNT(*) AS total');
    expect(page).toEqual({ rows: [], total: 3 });
  });
});
