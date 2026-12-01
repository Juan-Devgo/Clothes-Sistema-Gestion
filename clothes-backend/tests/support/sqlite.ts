import type { Database } from 'bun:sqlite';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';

export function memoryDb(): Database {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

/** Venta mínima de un cliente, para probar lo que depende de que tenga ventas */
export function insertSale(db: Database, customerId: string, id = 'sale-1'): void {
  db.query(
    `INSERT INTO sales (id, customer_id, method, state, currency, created_at, updated_at)
     VALUES ($id, $customerId, 'CASH', 'PAID', 'COP', $now, $now)`,
  ).run({ id, customerId, now: '2026-07-01T15:00:00.000Z' });
}

/** Detalle mínimo de una venta, para probar lo que depende de que un producto se haya vendido */
export function insertDetail(db: Database, productId: string, saleId = 'sale-1', id = 'detail-1'): void {
  db.query(
    `INSERT INTO product_details (id, product_id, sale_id, quantity, state, list_price_minor, unit_price_minor,
                                  currency, created_at, updated_at)
     VALUES ($id, $productId, $saleId, 1, 'PAID', 100, 100, 'COP', $now, $now)`,
  ).run({ id, productId, saleId, now: '2026-07-01T15:00:00.000Z' });
}
