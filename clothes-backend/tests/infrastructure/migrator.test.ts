import { describe, expect, test } from 'bun:test';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { SQLITE_MIGRATIONS } from '@/infrastructure/persistence/sqlite/migrations';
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

  describe('0003: método de la venta opcional', () => {
    const before = SQLITE_MIGRATIONS.filter((migration) => migration.name < '0003');

    /** Base en la versión anterior con una venta, su detalle y su abono */
    function legacyDatabase() {
      const db = openDatabase(':memory:');
      migrate(db, before);
      db.run(
        `INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at)
         VALUES ('c1', 'Ana', 'Pérez', '3000000000', ?, ?)`,
        [NOW, NOW],
      );
      db.run(
        `INSERT INTO accounts (id, customer_id, state, currency, created_at, updated_at)
         VALUES ('a1', 'c1', 'CREDIT', 'COP', ?, ?)`,
        [NOW, NOW],
      );
      db.run(
        `INSERT INTO products (id, name, price_minor, currency, stock, state, created_at, updated_at)
         VALUES ('p1', 'Blusa', 5000000, 'COP', 3, 'STOCK', ?, ?)`,
        [NOW, NOW],
      );
      db.run(
        `INSERT INTO sales (id, customer_id, method, state, currency, legacy_document_id, created_at, updated_at)
         VALUES ('s1', 'c1', 'NEQUI', 'CREDIT', 'COP', 'doc-1', ?, ?)`,
        [NOW, NOW],
      );
      db.run(
        `INSERT INTO product_details
           (id, product_id, sale_id, account_id, quantity, paid_quantity, state,
            list_price_minor, unit_price_minor, currency, created_at, updated_at)
         VALUES ('d1', 'p1', 's1', 'a1', 1, 0, 'CREDIT', 5000000, 5000000, 'COP', ?, ?)`,
        [NOW, NOW],
      );
      db.run(
        `INSERT INTO account_payments (id, account_id, sale_id, method, amount_minor, currency, created_at, updated_at)
         VALUES ('pay1', 'a1', 's1', 'CASH', 1000000, 'COP', ?, ?)`,
        [NOW, NOW],
      );
      return db;
    }

    const count = (db: ReturnType<typeof openDatabase>, table: string) =>
      db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()?.n;

    test('reconstruye la tabla sin borrar en cascada detalles ni abonos', () => {
      const db = legacyDatabase();

      expect(migrate(db)).toEqual(['0003_sale_method_optional.sql']);

      expect(db.query('SELECT id, method, legacy_document_id FROM sales').all()).toEqual([
        { id: 's1', method: 'NEQUI', legacy_document_id: 'doc-1' },
      ]);
      expect([count(db, 'product_details'), count(db, 'account_payments')]).toEqual([1, 1]);
      expect(db.query<{ foreign_keys: number }, []>('PRAGMA foreign_keys').get()?.foreign_keys).toBe(1);
      expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
    });

    test('acepta ventas sin método y mantiene las demás restricciones', () => {
      const db = legacyDatabase();
      migrate(db);

      const insertSale = (id: string, method: string | null) =>
        db.run(
          `INSERT INTO sales (id, customer_id, method, state, currency, created_at, updated_at)
           VALUES (?, 'c1', ?, 'SEPARATE', 'COP', ?, ?)`,
          [id, method, NOW, NOW],
        );
      expect(() => insertSale('s2', null)).not.toThrow();
      expect(() => insertSale('s3', 'BITCOIN')).toThrow(/CHECK/);
      expect(() =>
        db.run(
          `INSERT INTO sales (id, customer_id, state, currency, created_at, updated_at)
           VALUES ('s4', 'no-existe', 'PAID', 'COP', ?, ?)`,
          [NOW, NOW],
        ),
      ).toThrow(/FOREIGN KEY/);

      // La cascada sigue: borrar la venta borra sus detalles y abonos
      db.run("DELETE FROM sales WHERE id = 's1'");
      expect([count(db, 'product_details'), count(db, 'account_payments')]).toEqual([0, 0]);
    });

    test('deshace la migración que deja llaves foráneas rotas', () => {
      const db = legacyDatabase();
      const broken = { name: '9999_broken.sql', sql: "DELETE FROM customers WHERE id = 'c1'" };

      expect(() => migrate(db, [...SQLITE_MIGRATIONS, broken])).toThrow(/9999_broken\.sql.*sales/);

      expect(count(db, 'customers')).toBe(1);
      expect(db.query<{ foreign_keys: number }, []>('PRAGMA foreign_keys').get()?.foreign_keys).toBe(1);
    });
  });
});
