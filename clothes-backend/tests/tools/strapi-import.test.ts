import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';
import { FilesystemPhotoStorage } from '@/infrastructure/storage/filesystem-photo-storage';
import { importFromStrapi, type ImportReport } from '@/tools/strapi-import/import-from-strapi';
import { describeTarget, parseImportArgs, runImport } from '@/tools/strapi-import/cli';
import { reconcile } from '@/tools/strapi-import/reconcile';
import { readStrapi } from '@/tools/strapi-import/strapi-source';
import { postgresTarget, sqliteTarget, type ImportTarget } from '@/tools/strapi-import/target';
import { countRows, describeEachEngine, useTestDatabase, type TestDatabase } from '../support/engines';
import { StrapiFixture } from '../support/strapi-fixture';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const NOW = new Date('2026-11-30T15:00:00.000Z');
const at = (iso: string) => Date.parse(iso);

/**
 * Una tienda pequeña con los casos que la migración debe resolver:
 * promoción vigente al vender, ajuste manual, abono a una compra y a los
 * sueltos, producto en USD, precio con más de dos decimales, una cuenta sin
 * cliente, un usuario sin confirmar y un detalle con más unidades pagadas que
 * vendidas.
 */
function seedShop(f: StrapiFixture) {
  f.entity('up_users', { username: 'Luisa', email: 'luisa@example.com', password: '$2a$10$hash', confirmed: 1, blocked: 0 });
  f.entity('up_users', { username: 'Pendiente', email: 'pendiente@example.com', password: '$2a$10$otro', confirmed: 0, blocked: 0 });

  const armenia = f.entity('locations', { name: 'AXM', label: 'Armenia, Quindío', description: null });
  const textiles = f.entity('suppliers', { name: 'Textiles', phone: '+573200000001', email: '', offered_products: 'Telas', orders_count: 2 });
  f.link('suppliers_location_lnk', textiles, armenia);
  const tela = f.entity('supplies', { name: 'Tela roja', stock: 5 });
  f.link('supplies_supplier_lnk', tela, textiles);
  f.link('supplies_state_lnk', tela, f.lookup('supply_states', 'STOCK'));
  const order = f.entity('orders', { stock: 10 });
  f.link('orders_supply_lnk', order, tela);

  const ana = f.entity('customers', { first_name: 'Ana', last_name: 'Pérez', phone: '+573001111111', birthdate: '1990-05-04', email: 'ana@example.com', tastes: null });
  const luis = f.entity('customers', { first_name: 'Luis', last_name: 'Gómez', phone: '+573002222222', birthdate: null, email: '', tastes: 'Relojes' });
  const anaAccount = f.entity('accounts', { amount: 116_000, currency: 'COP' });
  f.link('accounts_customer_lnk', anaAccount, ana);
  f.link('accounts_state_lnk', anaAccount, f.lookup('account_states', 'FREE'));
  const luisAccount = f.entity('accounts', { amount: 0, currency: 'COP' });
  f.link('accounts_customer_lnk', luisAccount, luis);
  f.link('accounts_state_lnk', luisAccount, f.lookup('account_states', 'FREE'));
  const orphan = f.entity('accounts', { amount: 0, currency: 'COP' });
  f.link('accounts_state_lnk', orphan, f.lookup('account_states', 'FREE'));

  const promo = f.entity('promos', { name: 'Black Friday', description: '', valid_from: '2026-07-01', valid_to: '2026-07-31' });
  const discount = f.entity('promo_discounts', { type: 'percentage', value: 26 });
  f.link('promo_discounts_promo_lnk', discount, promo);

  const blusa = f.entity('products', { name: 'Blusa', description: 'Satinada', price: 50_000, currency: 'COP', stock: 4 });
  f.link('products_category_lnk', blusa, f.lookup('product_categories', 'CLOTHES'));
  f.link('products_subcategory_lnk', blusa, f.lookup('product_subcategories', 'BLOUSE'));
  f.link('products_state_lnk', blusa, f.lookup('product_states', 'STOCK'));
  f.link('products_promos_lnk', blusa, promo);
  f.photo(blusa, '/uploads/blusa_abc.png');
  const reloj = f.entity('products', { name: 'Reloj', description: '', price: 49.99, currency: 'USD', stock: 1 });
  f.link('products_category_lnk', reloj, f.lookup('product_categories', 'WATCHES'));
  f.link('products_state_lnk', reloj, f.lookup('product_states', 'STOCK'));
  const arete = f.entity('products', { name: 'Arete', description: '', price: 12_000.125, currency: 'COP', stock: 0 });
  f.link('products_state_lnk', arete, f.lookup('product_states', 'NO_STOCK'));

  const evento = f.entity('events', { name: 'Feria', description: 'Julio', valid_from: '2026-07-01', valid_to: '2026-07-15' });
  f.link('events_customers_lnk', evento, ana);

  // Compra fiada de Ana en julio: 2 blusas con 26 % (37.000 c/u) y 2.000 de descuento manual
  const sale = f.entity('sales', { amount: 100_000, currency: 'COP', description: null, adjustment: -2000 }, { createdAt: at('2026-07-10T15:00:00Z') });
  f.link('sales_customer_lnk', sale, ana);
  f.link('sales_method_lnk', sale, f.lookup('payment_methods', 'NEQUI'));
  f.link('sales_state_lnk', sale, f.lookup('sale_states', 'CREDIT'));
  const detail = f.entity('product_details', { quantity: 2, paid_quantity: 0 }, { createdAt: at('2026-07-10T15:00:01Z') });
  f.link('product_details_sale_lnk', detail, sale);
  f.link('product_details_product_lnk', detail, blusa);
  f.link('product_details_state_lnk', detail, f.lookup('product_detail_states', 'CREDIT'));
  const payment = f.entity('account_payments', { amount: 20_000, currency: 'COP' }, { createdAt: at('2026-07-12T15:00:00Z') });
  f.link('account_payments_account_lnk', payment, anaAccount);
  f.link('account_payments_sale_lnk', payment, sale);
  f.link('account_payments_method_lnk', payment, f.lookup('payment_methods', 'CASH'));

  // Producto suelto en la cuenta, en agosto (ya sin promoción): 1 blusa a 50.000,
  // con 3 unidades marcadas como pagadas de 1 y un abono de 50.000 a los sueltos
  const loose = f.entity('product_details', { quantity: 1, paid_quantity: 3 }, { createdAt: at('2026-08-05T15:00:00Z') });
  f.link('product_details_account_lnk', loose, anaAccount);
  f.link('product_details_product_lnk', loose, blusa);
  f.link('product_details_state_lnk', loose, f.lookup('product_detail_states', 'SEPARATE'));
  const loosePayment = f.entity('account_payments', { amount: 50_000, currency: 'COP' }, { createdAt: at('2026-08-06T15:00:00Z') });
  f.link('account_payments_account_lnk', loosePayment, anaAccount);
  f.link('account_payments_method_lnk', loosePayment, f.lookup('payment_methods', 'CASH'));

  // Solo en borrador: no se migra
  f.entity('customers', { first_name: 'Borrador', last_name: 'X', phone: '+573009999999', birthdate: null, email: null, tastes: null }, { published: false });
}

function imported(report: ImportReport, table: string) {
  return report.tables.find((row) => row.table === table);
}

/** El destino de la importación sobre la conexión de la base de prueba (la cierra la base) */
function targetOf(db: TestDatabase): ImportTarget {
  const { connection } = db;
  return connection.engine === 'sqlite' ? sqliteTarget(connection.db) : postgresTarget(connection.client);
}

let dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'strapi-import-'));
  dirs.push(dir);
  return dir;
}

let fixture: StrapiFixture;
let uploads: string;
let photosDir: string;

beforeEach(() => {
  fixture = new StrapiFixture();
  seedShop(fixture);
  uploads = tempDir();
  photosDir = tempDir();
  writeFileSync(join(uploads, 'blusa_abc.png'), PNG);
});

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

function run(db: TestDatabase) {
  return importFromStrapi({
    source: fixture.db,
    target: targetOf(db),
    uploadsDir: uploads,
    photos: new FilesystemPhotoStorage(photosDir),
    now: NOW,
  });
}

describeEachEngine('migración desde Strapi', (engine) => {
  const database = useTestDatabase(engine);

  test('pasa solo lo publicado, sin cuentas huérfanas ni usuarios sin confirmar', async () => {
    const db = database();
    const report = await run(db);

    expect(await countRows(db, 'customers')).toBe(2);
    expect(await countRows(db, 'accounts')).toBe(2);
    expect(await countRows(db, 'users')).toBe(1);
    expect(await countRows(db, 'products')).toBe(3);
    expect(await countRows(db, 'product_details')).toBe(2);
    expect(await countRows(db, 'account_payments')).toBe(2);
    expect(await countRows(db, 'event_customers')).toBe(1);
    expect(await countRows(db, 'orders')).toBe(1);
    expect(imported(report, 'accounts')).toEqual({ table: 'accounts', source: 3, imported: 2 });
    expect(imported(report, 'users')).toEqual({ table: 'users', source: 2, imported: 1 });
    expect(report.warnings).toContain('Cuentas: se omiten 1 sin cliente.');
    expect(report.warnings).toContain('Usuario pendiente@example.com: sin confirmar en Strapi, no se migra.');
  });

  test('fija el precio de cada detalle con la promoción vigente el día que se llevó', async () => {
    const db = database();
    await run(db);

    const details = await db.query<{ list: number; unit: number; promo: string | null; paid: number }>(
      `SELECT list_price_minor AS list, unit_price_minor AS unit, promo_id AS promo, paid_quantity AS paid
         FROM product_details ORDER BY created_at`,
    );
    const [promo] = await db.query<{ id: string }>('SELECT id FROM promos');
    expect(details).toEqual([
      { list: 5_000_000, unit: 3_700_000, promo: promo!.id, paid: 0 },
      // Agosto: la promoción ya venció. Las 3 unidades pagadas se acotan a 1
      { list: 5_000_000, unit: 5_000_000, promo: null, paid: 1 },
    ]);
  });

  test('pasa el dinero a unidades mínimas y avisa lo que cambia', async () => {
    const db = database();
    const report = await run(db);

    const prices = await db.query<{ name: string; price: number; currency: string }>(
      'SELECT name, price_minor AS price, currency FROM products ORDER BY name',
    );
    expect(prices).toEqual([
      { name: 'Arete', price: 1_200_013, currency: 'COP' },
      { name: 'Blusa', price: 5_000_000, currency: 'COP' },
      { name: 'Reloj', price: 4_999, currency: 'USD' },
    ]);
    const sales = await db.query<{ adjustment: number; method: string }>(
      'SELECT adjustment_minor AS adjustment, method FROM sales',
    );
    expect(sales).toEqual([{ adjustment: -200_000, method: 'NEQUI' }]);
    expect(report.warnings).toContain('Producto "Arete": el precio 12000.125 se redondea a 12000.13.');
    expect(report.warnings).toContain(
      'Productos en USD (1): quedan en USD, que está desactivada; cámbiales el precio a COP. Reloj.',
    );
    expect(report.warnings).toContain(
      'Detalle de "Blusa" en la cuenta de Ana Pérez: 3 unidades pagadas de 1; se acota a 1.',
    );
    expect(report.warnings).toContain('Proveedor "Textiles": Strapi contaba 2 pedidos y tiene 1.');
  });

  test('la conciliación da 0 diferencias y recalcula los estados con el libro', async () => {
    const db = database();
    const report = await run(db);

    expect(report.differences).toEqual([]);
    // Debe 2 × 37.000 − 2.000 − 20.000 = 52.000 de la compra; los sueltos están pagados
    const accounts = await db.query<{ state: string }>(
      "SELECT a.state FROM accounts a JOIN customers c ON c.id = a.customer_id WHERE c.first_name = 'Ana'",
    );
    expect(accounts).toEqual([{ state: 'CREDIT' }]);
    expect(report.warnings).toContain('Cuenta de Ana Pérez: Strapi guardaba COP $116.000 de deuda y el libro da COP $52.000.');
    expect(report.warnings).toContain('Cuenta de Ana Pérez: Strapi guardaba el estado FREE y el libro da CREDIT.');
    // El total guardado quedó viejo: la app anterior lo recalculaba con los precios del producto
    expect(report.warnings).toContain(
      'Venta del 2026-07-10 de Ana Pérez: Strapi guardaba un total de COP $100.000 y la app lo calculaba en COP $72.000.',
    );
  });

  test('copia la foto del producto con una clave nueva', async () => {
    const db = database();
    await run(db);

    const [product] = await db.query<{ key: string }>("SELECT photo_key AS key FROM products WHERE name = 'Blusa'");
    const key = product!.key;
    expect(key).toMatch(/^[\w-]+\.png$/);
    expect(readdirSync(photosDir)).toEqual([key]);
    expect(new Uint8Array(await Bun.file(join(photosDir, key)).arrayBuffer())).toEqual(PNG);
  });

  test('una foto que falta en disco deja el producto sin foto y avisa', async () => {
    rmSync(join(uploads, 'blusa_abc.png'));
    const db = database();
    const report = await run(db);

    expect(await db.query("SELECT photo_key FROM products WHERE name = 'Blusa'")).toEqual([{ photo_key: null }]);
    expect(report.warnings).toContain('Producto "Blusa": no se encontró la foto /uploads/blusa_abc.png.');
  });

  test('se puede repetir: borra lo anterior, también sus fotos, e importa de nuevo', async () => {
    const db = database();
    await run(db);
    await db.query(
      `INSERT INTO users (id, username, email, password_hash, created_at, updated_at)
       VALUES ('u-local', 'local', 'local@example.com', 'x', '2026-11-30', '2026-11-30')`,
    );
    const report = await run(db);

    expect(report.differences).toEqual([]);
    expect(await countRows(db, 'customers')).toBe(2);
    expect(await countRows(db, 'users')).toBe(1);
    expect(readdirSync(photosDir)).toHaveLength(1);
  });

  test('si falla la escritura la base queda como estaba y se borran las fotos nuevas', async () => {
    const db = database();
    await run(db);
    const before = readdirSync(photosDir);
    // Un nombre de usuario que ya existe en otra fila rompe la unicidad al insertar
    fixture.entity('up_users', { username: 'Luisa', email: 'otra@example.com', password: '$2a$10$x', confirmed: 1, blocked: 0 });

    await expect(run(db)).rejects.toThrow();
    expect(await countRows(db, 'customers')).toBe(2);
    expect(await countRows(db, 'users')).toBe(1);
    expect(readdirSync(photosDir)).toEqual(before);
  });

  test('la conciliación detecta lo que no cuadra', async () => {
    const db = database();
    const report = await run(db);
    expect(report.differences).toEqual([]);

    // Se altera la base nueva después de importar y se vuelve a conciliar
    await db.query('UPDATE account_payments SET amount_minor = amount_minor + 100 WHERE sale_id IS NULL');
    await db.query('DELETE FROM event_customers');
    const differences = await reconcile(readStrapi(fixture.db), targetOf(db));

    expect(differences).toContain('event_customers: se esperaban 1 filas y hay 0.');
    expect(differences).toContain('Abonos (COP): Strapi suma COP $70.000 y la base nueva COP $70.001.');
    expect(differences.some((line) => line.startsWith('Cuenta de Ana Pérez: disponible'))).toBe(true);
  });
});

describe('comando de la migración', () => {
  test('lee las opciones', () => {
    expect(parseImportArgs(['--source', 'copia.db', '--uploads', 'up', '--dry'])).toEqual({
      source: 'copia.db',
      uploads: 'up',
      dry: true,
    });
    // Sin `--uploads` usa la carpeta pública de Strapi junto a `.tmp/`
    expect(parseImportArgs(['--source', '/cms/.tmp/data.db'])).toEqual({
      source: '/cms/.tmp/data.db',
      uploads: '/cms/public/uploads',
      dry: false,
    });
    expect(() => parseImportArgs([])).toThrow('Falta --source <copia de data.db de Strapi>.');
    expect(() => parseImportArgs(['--source', 'a.db', '--otra'])).toThrow('Opción desconocida: --otra');
  });

  test('describe el destino sin credenciales', () => {
    const photos = { kind: 'filesystem', dir: 'data/photos' } as const;
    expect(describeTarget({ kind: 'sqlite', path: 'data/clothes.db' }, photos)).toBe(
      'la base SQLite data/clothes.db y las fotos de data/photos',
    );
    expect(
      describeTarget(
        { kind: 'postgres', client: 'data-api', resourceArn: 'arn:aws:rds:x', secretArn: 'arn:aws:secretsmanager:x', database: 'clothes' },
        { kind: 's3', bucket: 'fotos', prefix: 'products/' },
      ),
    ).toBe('la base clothes de Aurora (Data API) y las fotos de s3://fotos/products/');
    expect(
      describeTarget({ kind: 'postgres', client: 'url', url: 'postgres://yo:secreto@localhost:5432/clothes' }, photos),
    ).toBe('la base Postgres localhost:5432/clothes y las fotos de data/photos');
  });

  function prepareFiles() {
    const dir = tempDir();
    const source = join(dir, 'strapi.db');
    fixture.db.run(`VACUUM INTO '${source}'`);
    const target = join(dir, 'clothes.db');
    const db = openDatabase(target);
    migrate(db);
    db.close();
    return { source, target };
  }

  test('--dry concilia sin tocar la base ni las fotos', async () => {
    const { source, target } = prepareFiles();
    const lines: string[] = [];

    const code = await runImport(['--source', source, '--uploads', uploads, '--dry'], {
      persistence: { kind: 'sqlite', path: target },
      storage: { kind: 'filesystem', dir: photosDir },
      log: (line) => lines.push(line),
    });

    expect(code).toBe(0);
    const db = openDatabase(target);
    expect(db.query<{ n: number }, []>('SELECT count(*) AS n FROM customers').get()!.n).toBe(0);
    db.close();
    expect(readdirSync(photosDir)).toEqual([]);
    expect(lines).toContain('Modo de prueba: no se escribió nada.');
    expect(lines).toContain('Conciliación: 0 diferencias.');
  });

  test('sin --dry escribe en la base y deja la de Strapi intacta', async () => {
    const { source, target } = prepareFiles();
    const lines: string[] = [];

    const code = await runImport(['--source', source, '--uploads', uploads], {
      persistence: { kind: 'sqlite', path: target },
      storage: { kind: 'filesystem', dir: photosDir },
      log: (line) => lines.push(line),
    });

    expect(code).toBe(0);
    const db = openDatabase(target);
    expect(db.query<{ n: number }, []>('SELECT count(*) AS n FROM customers').get()!.n).toBe(2);
    db.close();
    expect(lines.some((line) => line.startsWith('customers'))).toBe(true);
    expect(readdirSync(photosDir)).toHaveLength(1);
  });

  test('un error en las opciones devuelve 1 y lo explica', async () => {
    const lines: string[] = [];
    const code = await runImport([], {
      persistence: { kind: 'sqlite', path: ':memory:' },
      storage: { kind: 'filesystem', dir: photosDir },
      log: (line) => lines.push(line),
    });

    expect(code).toBe(1);
    expect(lines).toEqual(['Falta --source <copia de data.db de Strapi>.']);
  });
});
