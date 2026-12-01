import { Database } from 'bun:sqlite';

/**
 * Base de Strapi mínima para probar la migración: solo las columnas que lee
 * `strapi-source.ts`. Igual que Strapi 5, cada registro se guarda dos veces
 * (borrador y publicado) con el mismo `document_id`, y las relaciones viven en
 * tablas `*_lnk` que apuntan a los ids de fila.
 */

const BASE = 'id INTEGER PRIMARY KEY, document_id TEXT, created_at INTEGER, updated_at INTEGER, published_at INTEGER';

const ENTITIES: Record<string, string> = {
  up_users: 'username TEXT, email TEXT, password TEXT, confirmed INTEGER, blocked INTEGER',
  locations: 'name TEXT, label TEXT, description TEXT',
  customers: 'first_name TEXT, last_name TEXT, phone TEXT, birthdate TEXT, email TEXT, tastes TEXT',
  accounts: 'amount REAL, currency TEXT',
  products: 'name TEXT, description TEXT, price REAL, currency TEXT, stock INTEGER',
  promos: 'name TEXT, description TEXT, valid_from TEXT, valid_to TEXT',
  promo_discounts: 'type TEXT, value REAL',
  events: 'name TEXT, description TEXT, valid_from TEXT, valid_to TEXT',
  sales: 'amount REAL, currency TEXT, description TEXT, adjustment INTEGER',
  product_details: 'quantity INTEGER, paid_quantity INTEGER',
  account_payments: 'amount REAL, currency TEXT',
  suppliers: 'name TEXT, phone TEXT, email TEXT, offered_products TEXT, orders_count INTEGER',
  supplies: 'name TEXT, stock INTEGER',
  orders: 'stock INTEGER',
  files: 'name TEXT, url TEXT, mime TEXT',
};

const LOOKUPS = [
  'account_states',
  'sale_states',
  'payment_methods',
  'product_states',
  'product_detail_states',
  'supply_states',
  'product_categories',
  'product_subcategories',
] as const;

export type Lookup = (typeof LOOKUPS)[number];

/** Tabla de enlace → [columna de origen, columna de destino] */
const LINKS: Record<string, [string, string]> = {
  accounts_customer_lnk: ['account_id', 'customer_id'],
  accounts_state_lnk: ['account_id', 'account_state_id'],
  account_payments_account_lnk: ['account_payment_id', 'account_id'],
  account_payments_sale_lnk: ['account_payment_id', 'sale_id'],
  account_payments_method_lnk: ['account_payment_id', 'payment_method_id'],
  product_details_account_lnk: ['product_detail_id', 'account_id'],
  product_details_product_lnk: ['product_detail_id', 'product_id'],
  product_details_sale_lnk: ['product_detail_id', 'sale_id'],
  product_details_state_lnk: ['product_detail_id', 'product_detail_state_id'],
  sales_customer_lnk: ['sale_id', 'customer_id'],
  sales_method_lnk: ['sale_id', 'payment_method_id'],
  sales_state_lnk: ['sale_id', 'sale_state_id'],
  products_category_lnk: ['product_id', 'product_category_id'],
  products_subcategory_lnk: ['product_id', 'product_subcategory_id'],
  products_promos_lnk: ['product_id', 'promo_id'],
  products_state_lnk: ['product_id', 'product_state_id'],
  promo_discounts_promo_lnk: ['promo_discount_id', 'promo_id'],
  events_customers_lnk: ['event_id', 'customer_id'],
  events_products_lnk: ['event_id', 'product_id'],
  orders_supply_lnk: ['order_id', 'supply_id'],
  suppliers_location_lnk: ['supplier_id', 'location_id'],
  supplies_supplier_lnk: ['supply_id', 'supplier_id'],
  supplies_state_lnk: ['supply_id', 'supply_state_id'],
};

const DAY = 86_400_000;

export class StrapiFixture {
  readonly db = new Database(':memory:', { strict: true });
  private documents = 0;
  private readonly lookupIds = new Map<string, number>();

  constructor() {
    for (const [table, columns] of Object.entries(ENTITIES)) this.db.run(`CREATE TABLE ${table} (${BASE}, ${columns})`);
    for (const table of LOOKUPS) this.db.run(`CREATE TABLE ${table} (${BASE}, name TEXT, label TEXT)`);
    for (const [table, [source, target]] of Object.entries(LINKS)) {
      this.db.run(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, ${source} INTEGER, ${target} INTEGER)`);
    }
    this.db.run(
      'CREATE TABLE files_related_mph (id INTEGER PRIMARY KEY, file_id INTEGER, related_id INTEGER, related_type TEXT, field TEXT)',
    );
  }

  /**
   * Guarda un registro como borrador y como publicado; devuelve el id de la fila
   * publicada, que es la que se migra. `published: false` deja solo el borrador.
   */
  entity(table: string, fields: Record<string, string | number | null>, options: Options = {}): number {
    const documentId = `doc-${table}-${++this.documents}`;
    const created = options.createdAt ?? Date.UTC(2026, 6, 1, 15) + this.documents * DAY;
    const columns = ['document_id', 'created_at', 'updated_at', 'published_at', ...Object.keys(fields)];
    const insert = this.db.query<{ id: number }, Record<string, string | number | null>>(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `$${c}`).join(', ')}) RETURNING id`,
    );
    const row = { document_id: documentId, created_at: created, updated_at: created, ...fields };
    const draft = insert.get({ ...row, published_at: null })!.id;
    if (options.published === false) return draft;
    return insert.get({ ...row, published_at: created + 1 })!.id;
  }

  link(table: string, source: number, target: number): void {
    const [from, to] = LINKS[table]!;
    this.db.query(`INSERT INTO ${table} (${from}, ${to}) VALUES ($source, $target)`).run({ source, target });
  }

  /** Id publicado de un valor de catálogo (`CREDIT`, `CASH`…), creado la primera vez */
  lookup(table: Lookup, name: string): number {
    const key = `${table}:${name}`;
    const known = this.lookupIds.get(key);
    if (known !== undefined) return known;
    const id = this.entity(table, { name, label: name });
    this.lookupIds.set(key, id);
    return id;
  }

  photo(productId: number, url: string): void {
    const file = this.db
      .query<{ id: number }, { url: string }>(
        "INSERT INTO files (name, url, mime, published_at) VALUES ('foto', $url, 'image/png', 1) RETURNING id",
      )
      .get({ url })!.id;
    this.db
      .query(
        "INSERT INTO files_related_mph (file_id, related_id, related_type, field) VALUES ($file, $product, 'api::product.product', 'photo')",
      )
      .run({ file, product: productId });
  }
}

interface Options {
  createdAt?: number;
  published?: boolean;
}
