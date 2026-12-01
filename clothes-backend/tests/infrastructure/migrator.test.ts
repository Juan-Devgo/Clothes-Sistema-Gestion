import { describe, expect, test } from 'bun:test';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';

const NOW = '2026-07-01T15:00:00.000Z';

function freshDatabase() {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

function tableNames(db: ReturnType<typeof openDatabase>) {
  return db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((row) => row.name);
}

describe('migrate', () => {
  test('crea el esquema completo', () => {
    const db = freshDatabase();

    expect(tableNames(db)).toEqual([
      'account_payments',
      'accounts',
      'auth_codes',
      'customers',
      'event_customers',
      'event_products',
      'events',
      'locations',
      'orders',
      'pending_registrations',
      'product_categories',
      'product_details',
      'product_promos',
      'product_subcategories',
      'products',
      'promos',
      'sales',
      'schema_migrations',
      'sessions',
      'suppliers',
      'supplies',
      'users',
    ]);
  });

  test('es idempotente', () => {
    const db = freshDatabase();
    expect(migrate(db)).toEqual([]);
  });

  test('registra las migraciones aplicadas', () => {
    const db = openDatabase(':memory:');
    const applied = migrate(db);
    expect(applied[0]).toBe('0001_init.sql');
  });

  test('siembra las categorías y subcategorías', () => {
    const db = freshDatabase();
    const count = (table: string) =>
      db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()?.n;

    expect(count('product_categories')).toBe(8);
    expect(count('product_subcategories')).toBe(19);
  });

  test('aplica las llaves foráneas', () => {
    const db = freshDatabase();
    expect(() =>
      db.run(
        `INSERT INTO accounts (id, customer_id, state, currency, created_at, updated_at)
         VALUES ('a1', 'no-existe', 'FREE', 'COP', ?, ?)`,
        [NOW, NOW],
      ),
    ).toThrow(/FOREIGN KEY/);
  });

  describe('restricciones de product_details', () => {
    function seed() {
      const db = freshDatabase();
      db.run(
        `INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at)
         VALUES ('c1', 'Ana', 'Pérez', '3000000000', ?, ?)`,
        [NOW, NOW],
      );
      db.run(
        `INSERT INTO products (id, name, price_minor, currency, stock, state, created_at, updated_at)
         VALUES ('p1', 'Blusa', 5000000, 'COP', 3, 'STOCK', ?, ?)`,
        [NOW, NOW],
      );
      db.run(
        `INSERT INTO sales (id, customer_id, method, state, currency, created_at, updated_at)
         VALUES ('s1', 'c1', 'CASH', 'CREDIT', 'COP', ?, ?)`,
        [NOW, NOW],
      );
      return db;
    }

    const insertDetail = (
      db: ReturnType<typeof openDatabase>,
      values: { state?: string; quantity?: number; paid?: number; saleId?: string | null },
    ) =>
      db.run(
        `INSERT INTO product_details
           (id, product_id, sale_id, quantity, paid_quantity, state,
            list_price_minor, unit_price_minor, currency, created_at, updated_at)
         VALUES ('d1', 'p1', ?, ?, ?, ?, 5000000, 5000000, 'COP', ?, ?)`,
        [
          values.saleId === undefined ? 's1' : values.saleId,
          values.quantity ?? 2,
          values.paid ?? 0,
          values.state ?? 'CREDIT',
          NOW,
          NOW,
        ],
      );

    test('acepta un detalle válido', () => {
      expect(() => insertDetail(seed(), {})).not.toThrow();
    });

    test('rechaza un estado desconocido', () => {
      expect(() => insertDetail(seed(), { state: 'GRATIS' })).toThrow(/CHECK/);
    });

    test('rechaza más unidades pagadas que la cantidad', () => {
      expect(() => insertDetail(seed(), { quantity: 2, paid: 3 })).toThrow(/CHECK/);
    });

    test('rechaza un detalle sin venta ni cuenta', () => {
      expect(() => insertDetail(seed(), { saleId: null })).toThrow(/CHECK/);
    });
  });
});
