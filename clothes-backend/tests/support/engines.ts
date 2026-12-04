import { afterAll, afterEach, beforeAll, beforeEach, describe } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { SQL } from 'bun';
import type { Clock } from '@/domain/shared/ports';
import { BunSqlClient } from '@/infrastructure/persistence/postgres/client/bun-sql-client';
import type { SqlClient, SqlParams } from '@/infrastructure/persistence/postgres/client/sql-client';
import { createPostgresDaos, createPostgresPersistence } from '@/infrastructure/persistence/postgres/create-postgres-persistence';
import { PostgresDatabase } from '@/infrastructure/persistence/postgres/postgres-database';
import type { DaoSet, Persistence } from '@/infrastructure/persistence/shared/persistence';
import { createSqliteDaos, createSqlitePersistence } from '@/infrastructure/persistence/sqlite/create-sqlite-persistence';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { FixedClock } from './fakes';

/**
 * Los motores contra los que corre la suite de persistencia. SQLite siempre;
 * Postgres solo con `POSTGRES_TEST_URL` (cada base de prueba es un esquema
 * nuevo que se crea y se borra). Ver `.env.example`.
 */

export type EngineName = 'sqlite' | 'postgres';

/** La conexión de un motor, para lo que va por fuera de los repositorios (el importador de Strapi) */
export type EngineConnection = { engine: 'sqlite'; db: Database } | { engine: 'postgres'; client: SqlClient };

/** Una base de prueba recién migrada */
export interface TestDatabase {
  readonly engine: EngineName;
  readonly persistence: Persistence;
  /** Los DAO del motor, para probar el SQL sin pasar por los repositorios */
  readonly daos: DaoSet;
  /** La conexión abierta; la cierra `close` */
  readonly connection: EngineConnection;
  /** SQL de prueba con parámetros `:nombre`. Escribirlo de forma que valga en los dos motores. */
  query<R = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<R[]>;
  close(): Promise<void>;
}

export interface TestEngine {
  readonly name: EngineName;
  /** Por qué no corre; `undefined` si corre */
  readonly skip?: string;
  open(options?: { clock?: Clock }): Promise<TestDatabase>;
}

const POSTGRES_URL = Bun.env.POSTGRES_TEST_URL;

const sqliteEngine: TestEngine = {
  name: 'sqlite',
  async open({ clock = new FixedClock() } = {}) {
    const db = openDatabase(':memory:');
    const persistence = createSqlitePersistence({ db, clock });
    await persistence.migrate();
    return {
      engine: 'sqlite',
      persistence,
      daos: createSqliteDaos(db),
      connection: { engine: 'sqlite', db },
      query: async <R>(sql: string, params: SqlParams = {}) => db.query<R, SqlParams>(sql).all(params),
      close: async () => db.close(),
    };
  },
};

const postgresEngine: TestEngine = {
  name: 'postgres',
  skip: POSTGRES_URL ? undefined : 'define POSTGRES_TEST_URL para probar contra Postgres',
  async open({ clock = new FixedClock() } = {}) {
    const url = POSTGRES_URL ?? '';
    // Un esquema por base de prueba: no toca nada más del servidor
    const schema = `clothes_test_${crypto.randomUUID().replaceAll('-', '')}`;
    const admin = new SQL({ url, max: 1 });
    await admin.unsafe(`CREATE SCHEMA ${schema}`);

    const client = new BunSqlClient({ url, searchPath: schema, max: 4 });
    const persistence = createPostgresPersistence({ client, clock });
    await persistence.migrate();
    return {
      engine: 'postgres',
      persistence,
      daos: createPostgresDaos(new PostgresDatabase(client)),
      connection: { engine: 'postgres', client },
      query: async <R>(sql: string, params?: SqlParams) => (await client.query<R>(sql, params)).rows,
      close: async () => {
        await client.close();
        await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
        await admin.close();
      },
    };
  },
};

export const TEST_ENGINES: readonly TestEngine[] = [sqliteEngine, postgresEngine];

export const SQLITE_ENGINE = sqliteEngine;

export const POSTGRES_ENGINE = postgresEngine;

/** `describe` de un motor: `título [motor]`, omitido con la razón si el motor no corre */
export function describeOnEngine(engine: TestEngine, title: string, suite: (engine: TestEngine) => void): void {
  const name = `${title} [${engine.name}]`;
  if (engine.skip) describe.skip(`${name} (omitido: ${engine.skip})`, () => suite(engine));
  else describe(name, () => suite(engine));
}

/** Un `describe` por motor: `título [sqlite]`, `título [postgres]` (omitido sin `POSTGRES_TEST_URL`) */
export function describeEachEngine(title: string, suite: (engine: TestEngine) => void): void {
  for (const engine of TEST_ENGINES) describeOnEngine(engine, title, suite);
}

/**
 * Base nueva para cada test (`each`) o una para todo el `describe` (`all`).
 * Devuelve cómo leerla dentro de los tests.
 */
export function useTestDatabase(
  engine: TestEngine,
  { scope = 'each', clock }: { scope?: 'each' | 'all'; clock?: () => Clock } = {},
): () => TestDatabase {
  let current: TestDatabase | undefined;
  const open = async () => {
    current = await engine.open({ clock: clock?.() });
  };
  const close = async () => {
    await current?.close();
    current = undefined;
  };

  if (scope === 'each') {
    beforeEach(open);
    afterEach(close);
  } else {
    beforeAll(open);
    afterAll(close);
  }

  return () => {
    if (!current) throw new Error('La base de prueba no está abierta');
    return current;
  };
}

const SEED_NOW = '2026-07-01T15:00:00.000Z';

/** Cliente mínimo, para probar lo que depende de que exista */
export async function insertCustomer(db: TestDatabase, id = 'c-1', phone = '+571'): Promise<void> {
  await db.query(
    `INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at)
     VALUES (:id, 'Ana', 'Pérez', :phone, :now, :now)`,
    { id, phone, now: SEED_NOW },
  );
}

/** Venta mínima de un cliente, para probar lo que depende de que tenga ventas */
export async function insertSale(db: TestDatabase, customerId: string, id = 'sale-1'): Promise<void> {
  await db.query(
    `INSERT INTO sales (id, customer_id, method, state, currency, created_at, updated_at)
     VALUES (:id, :customerId, 'CASH', 'PAID', 'COP', :now, :now)`,
    { id, customerId, now: SEED_NOW },
  );
}

/** Detalle mínimo de una venta, para probar lo que depende de que un producto se haya vendido */
export async function insertDetail(db: TestDatabase, productId: string, saleId = 'sale-1', id = 'detail-1'): Promise<void> {
  await db.query(
    `INSERT INTO product_details (id, product_id, sale_id, quantity, state, list_price_minor, unit_price_minor,
                                  currency, created_at, updated_at)
     VALUES (:id, :productId, :saleId, 1, 'PAID', 100, 100, 'COP', :now, :now)`,
    { id, productId, saleId, now: SEED_NOW },
  );
}

/** Cuántas filas tiene una tabla */
export async function countRows(db: TestDatabase, table: string): Promise<number> {
  const [row] = await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
  return row?.n ?? 0;
}
