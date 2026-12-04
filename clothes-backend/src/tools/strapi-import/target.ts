import type { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PersistenceConfig } from '@/config/env';
import { LedgerSync } from '@/application/ledger/ledger-sync';
import type { LedgerRepository } from '@/domain/ledger/ledger-repository';
import { createSqlClient } from '@/infrastructure/create-infrastructure';
import type { SqlClient, SqlParams } from '@/infrastructure/persistence/postgres/client/sql-client';
import { LedgerDao as PostgresLedgerDao } from '@/infrastructure/persistence/postgres/dao/sale-daos';
import { migratePostgres } from '@/infrastructure/persistence/postgres/migrator';
import { PostgresDatabase, PostgresStatementRunner } from '@/infrastructure/persistence/postgres/postgres-database';
import { DaoLedgerRepository } from '@/infrastructure/persistence/shared/repositories/sale-repositories';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { LedgerDao as SqliteLedgerDao } from '@/infrastructure/persistence/sqlite/dao/ledger-dao';
import { migrate as migrateSqlite } from '@/infrastructure/persistence/sqlite/migrator';
import { SqliteGate } from '@/infrastructure/persistence/sqlite/sqlite-gate';
import { SqliteStatementRunner } from '@/infrastructure/persistence/sqlite/sqlite-statement-runner';
import { IMPORT_TABLES, type CatalogCodes, type ImportPlan, type PlanRow } from './plan';

/**
 * Escritura de la importación en la base nueva (solo SQL)
 *
 * Es una herramienta de una sola vez: inserta las filas del plan tal cual
 * (con sus fechas y `legacy_document_id`), sin pasar por los casos de uso, que
 * pondrían fechas nuevas. Lo único que sí pasa por la aplicación es el libro de
 * cuentas, para que los estados queden como los calcula el sistema nuevo.
 *
 * Vale para los dos motores: el SQL usa parámetros `:nombre` y se escribe de
 * forma que corra igual en SQLite y en Postgres (Aurora por la Data API o una URL).
 */

/** La base destino, igual en SQLite y Postgres */
export interface ImportTarget {
  /** Filas de una consulta; dentro de `transaction`, en esa transacción */
  all<R>(sql: string, params?: SqlParams): Promise<R[]>;
  /** Una escritura; dentro de `transaction`, en esa transacción */
  run(sql: string, params?: SqlParams): Promise<void>;
  /** Atómico: si `work` rechaza, la base queda como estaba */
  transaction<T>(work: () => Promise<T>): Promise<T>;
  /** El libro de cuentas del motor, en la misma conexión y transacción */
  ledgers: LedgerRepository;
  /** Aplica las migraciones pendientes */
  migrate(): Promise<void>;
  close(): Promise<void>;
}

/** Destino sobre una conexión SQLite abierta con `openDatabase`. `close` la cierra. */
export function sqliteTarget(db: Database): ImportTarget {
  const gate = new SqliteGate(db);
  return {
    all: <R>(sql: string, params: SqlParams = {}) =>
      gate.statement(() => db.query<R, SqlParams>(sql).all(params)),
    run: async (sql, params = {}) => {
      await gate.statement(() => db.query<unknown, SqlParams>(sql).run(params));
    },
    transaction: (work) => gate.transaction(work),
    ledgers: new DaoLedgerRepository(new SqliteLedgerDao(db), new SqliteStatementRunner(gate)),
    migrate: async () => {
      migrateSqlite(db);
    },
    close: async () => db.close(),
  };
}

/** Destino sobre un cliente de Postgres (`DataApiClient` o `BunSqlClient`). `close` lo cierra. */
export function postgresTarget(client: SqlClient): ImportTarget {
  const db = new PostgresDatabase(client);
  return {
    all: (sql, params) => db.all(sql, params),
    run: async (sql, params) => {
      await db.run(sql, params);
    },
    transaction: (work) => db.transaction(work),
    ledgers: new DaoLedgerRepository(new PostgresLedgerDao(db), new PostgresStatementRunner()),
    migrate: async () => {
      await migratePostgres(db);
    },
    close: () => client.close(),
  };
}

/** El destino que eligen las mismas variables que la API (`PERSISTENCE`, `DATABASE_PATH`, `AURORA_*`…) */
export function openTarget(config: PersistenceConfig): ImportTarget {
  if (config.kind === 'postgres') return postgresTarget(createSqlClient(config));
  if (config.path !== ':memory:') mkdirSync(dirname(config.path), { recursive: true });
  return sqliteTarget(openDatabase(config.path));
}

/** Tablas que se vacían antes de importar, de las que referencian a las referenciadas */
const CLEARED_TABLES = [
  ...[...IMPORT_TABLES].reverse().filter((table) => table !== 'users'),
  'sessions',
  'auth_codes',
  'pending_registrations',
  'users',
];

/**
 * Filas por sentencia al insertar. Con la Data API cada sentencia es una
 * llamada HTTPS: agrupar ahorra viajes. Con ~20 columnas quedan unos 500
 * parámetros por sentencia, lejos de los límites de SQLite y de la Data API.
 */
const INSERT_BATCH = 25;

export async function readCatalog(db: ImportTarget): Promise<CatalogCodes> {
  const categories = await db.all<{ code: string }>('SELECT code FROM product_categories');
  const subcategories = await db.all<{ code: string; category: string }>(
    'SELECT code, category_code AS category FROM product_subcategories',
  );
  return {
    categories: new Set(categories.map((row) => row.code)),
    subcategories: new Map(subcategories.map((row) => [row.code, row.category])),
  };
}

/** Claves de las fotos que hay hoy: se borran cuando la importación queda guardada */
export async function currentPhotoKeys(db: ImportTarget): Promise<string[]> {
  const rows = await db.all<{ key: string }>('SELECT photo_key AS key FROM products WHERE photo_key IS NOT NULL');
  return rows.map((row) => row.key);
}

export async function countRows(db: ImportTarget, table: string): Promise<number> {
  const [row] = await db.all<{ n: number }>(`SELECT count(*) AS n FROM ${table}`);
  return row?.n ?? 0;
}

/** Inserta las filas en grupos de `INSERT_BATCH` con las mismas columnas, en orden */
async function insertRows(db: ImportTarget, table: string, rows: readonly PlanRow[]): Promise<void> {
  let index = 0;
  while (index < rows.length) {
    const columns = Object.keys(rows[index]!);
    const signature = columns.join(',');
    const batch: PlanRow[] = [];
    while (index < rows.length && batch.length < INSERT_BATCH && Object.keys(rows[index]!).join(',') === signature) {
      batch.push(rows[index]!);
      index += 1;
    }

    const params: SqlParams = {};
    const values = batch.map((row, rowIndex) => {
      const names = columns.map((column) => {
        const name = `r${rowIndex}_${column}`;
        params[name] = row[column] ?? null;
        return `:${name}`;
      });
      return `(${names.join(', ')})`;
    });
    await db.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values.join(', ')}`, params);
  }
}

/**
 * Reemplaza todos los datos por los del plan y recalcula cada cuenta con el
 * libro, en una sola transacción: si algo falla, la base queda como estaba.
 * Las sentencias van en serie (la Data API no admite paralelas en una transacción).
 */
export async function writePlan(db: ImportTarget, plan: ImportPlan, now: Date): Promise<void> {
  const ledger = new LedgerSync(db.ledgers);

  await db.transaction(async () => {
    for (const table of CLEARED_TABLES) await db.run(`DELETE FROM ${table}`);
    for (const table of IMPORT_TABLES) await insertRows(db, table, plan.rows[table]);
    for (const row of plan.rows.accounts) {
      const account = await db.ledgers.account(String(row.id));
      if (account) await ledger.sync(account, now);
    }
  });
}
