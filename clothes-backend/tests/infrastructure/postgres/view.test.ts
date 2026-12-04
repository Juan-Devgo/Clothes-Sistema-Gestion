import { describe, expect, test } from 'bun:test';
import { parseListQuery, listSpec } from '@/domain/shared/list-query';
import { View } from '@/infrastructure/persistence/postgres/dao/view';
import type { PostgresDatabase } from '@/infrastructure/persistence/postgres/postgres-database';

/** Una base que no consulta nada: guarda el SQL que recibe */
function recordingDb() {
  const sql: string[] = [];
  const db = {
    get: async (text: string) => {
      sql.push(text);
      return { total: 0 };
    },
    all: async (text: string) => {
      sql.push(text);
      return [];
    },
  };
  return { db: db as unknown as PostgresDatabase, sql };
}

const SPEC = listSpec(['name', 'phone'], ['name']);

describe('View de Postgres', () => {
  test('la búsqueda en varios campos no lleva literales con barra (la Data API los lee mal)', async () => {
    const { db, sql } = recordingDb();
    const view = new View(db, {
      sql: 'SELECT id, name, phone FROM customers',
      search: { name: 'name', phone: 'phone' },
      sort: { name: 'name' },
      defaultOrder: 'name',
    });

    await view.page(parseListQuery(SPEC, { search: 'ana' }));

    expect(sql).toHaveLength(2);
    for (const text of sql) {
      expect(text).toContain('name ILIKE :search OR phone ILIKE :search');
      expect(text).not.toContain('\\');
    }
  });
});
