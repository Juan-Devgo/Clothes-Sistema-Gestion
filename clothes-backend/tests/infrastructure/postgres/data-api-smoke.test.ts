import { describe, expect, test } from 'bun:test';
import { CUSTOMER_LIST } from '@/domain/customer/customer';
import { Location } from '@/domain/location/location';
import { parseListQuery } from '@/domain/shared/list-query';
import { DuplicateKeyError } from '@/domain/shared/errors';
import { DataApiClient } from '@/infrastructure/persistence/postgres/client/data-api-client';
import { createPostgresDaos } from '@/infrastructure/persistence/postgres/create-postgres-persistence';
import { POSTGRES_MIGRATIONS } from '@/infrastructure/persistence/postgres/migrations';
import { migratePostgres } from '@/infrastructure/persistence/postgres/migrator';
import { PostgresDatabase, PostgresStatementRunner } from '@/infrastructure/persistence/postgres/postgres-database';
import { createRepositories } from '@/infrastructure/persistence/shared/persistence';
import { FixedClock } from '../../support/fakes';

/**
 * Prueba de humo contra un Aurora real por la Data API. Solo corre con
 * `AURORA_TEST_RESOURCE_ARN`, `AURORA_TEST_SECRET_ARN` y `AURORA_TEST_DATABASE`
 * (y credenciales y región de AWS en el entorno; ver `.env.example`).
 * Todo pasa dentro de una transacción que se deshace al final: no deja nada.
 */

const resourceArn = Bun.env.AURORA_TEST_RESOURCE_ARN;
const secretArn = Bun.env.AURORA_TEST_SECRET_ARN;
const database = Bun.env.AURORA_TEST_DATABASE;
const configured = Boolean(resourceArn && secretArn && database);

const NOW = new Date('2026-07-01T15:00:00.000Z');

class Rollback extends Error {}

const suite = configured ? describe : describe.skip;
const skipReason = ' (omitido: define AURORA_TEST_RESOURCE_ARN, AURORA_TEST_SECRET_ARN y AURORA_TEST_DATABASE)';

suite(`Data API contra Aurora${configured ? '' : skipReason}`, () => {
  test('migra un esquema temporal, escribe, lee, traduce errores y lo deshace todo', async () => {
    const client = new DataApiClient({ resourceArn: resourceArn ?? '', secretArn: secretArn ?? '', database: database ?? '' });
    const db = new PostgresDatabase(client);
    const schema = `clothes_smoke_${crypto.randomUUID().replaceAll('-', '')}`;

    try {
      await db.transaction(async () => {
        await db.run(`CREATE SCHEMA ${schema}`);
        await db.run(`SET LOCAL search_path TO ${schema}`);
        expect(await migratePostgres(db)).toEqual(POSTGRES_MIGRATIONS.map((migration) => migration.name));

        const daos = createPostgresDaos(db);
        const repos = createRepositories(daos, new PostgresStatementRunner(), new FixedClock(NOW));
        await repos.locations.save(Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'loc-1', now: NOW }));
        expect((await repos.locations.findById('loc-1'))?.toSnapshot().label).toBe('Armenia');
        expect((await repos.catalog.categories()).length).toBeGreaterThan(0);

        // Listado: la página y el total en una sola sentencia; más allá del final se cuenta aparte
        for (const [id, firstName, phone] of [['c-1', 'Ana', '301'], ['c-2', 'Andrés', '302'], ['c-3', 'Juana', '303']] as const) {
          await db.run(
            `INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at)
             VALUES (:id, :firstName, 'Prueba', :phone, :now, :now)`,
            { id, firstName, phone, now: NOW.toISOString() },
          );
        }
        const list = (raw: Record<string, string>) => daos.customers.view.page(parseListQuery(CUSTOMER_LIST, raw));
        const first = await list({ search: 'AN', pageSize: '2' });
        expect(first.total).toBe(3);
        expect(first.rows.map((row) => row.id)).toEqual(['c-1', 'c-2']);
        expect(first.rows[0]).not.toHaveProperty('page_total_count');
        expect(await list({ search: 'an', pageSize: '2', page: '3' })).toEqual({ rows: [], total: 3 });
        expect(await list({ search: 'zzz' })).toEqual({ rows: [], total: 0 });

        // Un error deja la transacción inservible: se prueba al final
        await expect(
          repos.locations.save(Location.create({ name: 'AXM', label: 'Otra' }, { id: 'loc-2', now: NOW })),
        ).rejects.toThrow(DuplicateKeyError);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    } finally {
      await client.close();
    }
  }, 120_000);
});
