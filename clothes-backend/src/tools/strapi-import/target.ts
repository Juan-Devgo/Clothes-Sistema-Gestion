import type { Database } from 'bun:sqlite';
import { LedgerSync } from '@/application/ledger/ledger-sync';
import { LedgerDao } from '@/infrastructure/persistence/sqlite/dao/ledger-dao';
import { SqliteLedgerRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-ledger-repository';
import { IMPORT_TABLES, type CatalogCodes, type ImportPlan, type PlanRow } from './plan';

/**
 * Escritura de la importación en la base nueva (solo SQL)
 *
 * Es una herramienta de una sola vez: inserta las filas del plan tal cual
 * (con sus fechas y `legacy_document_id`), sin pasar por los casos de uso, que
 * pondrían fechas nuevas. Lo único que sí pasa por la aplicación es el libro de
 * cuentas, para que los estados queden como los calcula el sistema nuevo.
 */

/** Tablas que se vacían antes de importar, de las que referencian a las referenciadas */
const CLEARED_TABLES = [
  ...[...IMPORT_TABLES].reverse().filter((table) => table !== 'users'),
  'sessions',
  'auth_codes',
  'pending_registrations',
  'users',
];

export function readCatalog(db: Database): CatalogCodes {
  const categories = db.query<{ code: string }, []>('SELECT code FROM product_categories').all();
  const subcategories = db
    .query<{ code: string; category: string }, []>('SELECT code, category_code AS category FROM product_subcategories')
    .all();
  return {
    categories: new Set(categories.map((row) => row.code)),
    subcategories: new Map(subcategories.map((row) => [row.code, row.category])),
  };
}

/** Claves de las fotos que hay hoy: se borran cuando la importación queda guardada */
export function currentPhotoKeys(db: Database): string[] {
  return db
    .query<{ key: string }, []>('SELECT photo_key AS key FROM products WHERE photo_key IS NOT NULL')
    .all()
    .map((row) => row.key);
}

export function countRows(db: Database, table: string): number {
  return db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()!.n;
}

function insertRows(db: Database, table: string, rows: readonly PlanRow[]): void {
  const statements = new Map<string, ReturnType<Database['query']>>();
  for (const row of rows) {
    const columns = Object.keys(row);
    const signature = columns.join(',');
    let statement = statements.get(signature);
    if (!statement) {
      statement = db.query(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((column) => `$${column}`).join(', ')})`,
      );
      statements.set(signature, statement);
    }
    statement.run(row);
  }
}

/**
 * Reemplaza todos los datos por los del plan y recalcula cada cuenta con el
 * libro, en una sola transacción: si algo falla, la base queda como estaba.
 */
export function writePlan(db: Database, plan: ImportPlan, now: Date): void {
  const ledgers = new SqliteLedgerRepository(new LedgerDao(db));
  const ledger = new LedgerSync(ledgers);

  db.transaction(() => {
    for (const table of CLEARED_TABLES) db.run(`DELETE FROM ${table}`);
    for (const table of IMPORT_TABLES) insertRows(db, table, plan.rows[table]);
    for (const row of plan.rows.accounts) {
      const account = ledgers.account(String(row.id));
      if (account) ledger.sync(account, now);
    }
  })();
}
