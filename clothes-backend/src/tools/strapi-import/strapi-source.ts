import type { Database } from 'bun:sqlite';

/**
 * Lectura de la base de Strapi (solo SQL, solo lectura)
 *
 * Strapi 5 guarda cada registro dos veces, como borrador y como publicado, con
 * el mismo `document_id`. Solo se toma la fila publicada. Las relaciones viven
 * en tablas `*_lnk` que unen ids de fila; desde una fila publicada siempre
 * apuntan a filas publicadas, así que basta con leer el enlace por su origen.
 * Los catálogos (estados, métodos de pago, categorías) se resuelven a su `name`,
 * que es el mismo código que usa la base nueva.
 */

/** Lo común a toda fila publicada */
export interface StrapiRecord {
  id: number;
  documentId: string;
  createdAt: string;
  updatedAt: string;
}

export interface StrapiUser extends StrapiRecord {
  username: string;
  email: string;
  password: string;
  confirmed: boolean;
  blocked: boolean;
}

export interface StrapiLocation extends StrapiRecord {
  name: string;
  label: string;
  description: string | null;
}

export interface StrapiCustomer extends StrapiRecord {
  firstName: string;
  lastName: string;
  phone: string | null;
  birthdate: string | null;
  email: string | null;
  tastes: string | null;
}

export interface StrapiAccount extends StrapiRecord {
  customerId: number | null;
  state: string | null;
  /** Deuda que guardaba Strapi, en pesos */
  amount: number | null;
  currency: string | null;
}

export interface StrapiProduct extends StrapiRecord {
  name: string;
  description: string | null;
  price: number | null;
  currency: string | null;
  stock: number | null;
  state: string | null;
  category: string | null;
  subcategory: string | null;
  promoIds: number[];
  /** URL de la foto en Strapi (`/uploads/…`) */
  photoUrl: string | null;
}

export interface StrapiPromo extends StrapiRecord {
  name: string;
  description: string | null;
  validFrom: string | null;
  validTo: string | null;
  discount: { type: string; value: number } | null;
}

export interface StrapiEvent extends StrapiRecord {
  name: string;
  description: string | null;
  validFrom: string | null;
  validTo: string | null;
  customerIds: number[];
  productIds: number[];
}

export interface StrapiSale extends StrapiRecord {
  customerId: number | null;
  method: string | null;
  state: string | null;
  amount: number | null;
  adjustment: number | null;
  currency: string | null;
  description: string | null;
}

export interface StrapiDetail extends StrapiRecord {
  productId: number | null;
  saleId: number | null;
  accountId: number | null;
  state: string | null;
  quantity: number | null;
  paidQuantity: number | null;
}

export interface StrapiPayment extends StrapiRecord {
  accountId: number | null;
  saleId: number | null;
  method: string | null;
  amount: number | null;
  currency: string | null;
}

export interface StrapiSupplier extends StrapiRecord {
  name: string;
  phone: string | null;
  email: string | null;
  offeredProducts: string | null;
  ordersCount: number | null;
  locationId: number | null;
}

export interface StrapiSupply extends StrapiRecord {
  name: string;
  stock: number | null;
  state: string | null;
  supplierId: number | null;
}

export interface StrapiOrder extends StrapiRecord {
  supplyId: number | null;
  quantity: number | null;
}

export interface StrapiData {
  users: StrapiUser[];
  locations: StrapiLocation[];
  customers: StrapiCustomer[];
  accounts: StrapiAccount[];
  products: StrapiProduct[];
  promos: StrapiPromo[];
  events: StrapiEvent[];
  sales: StrapiSale[];
  details: StrapiDetail[];
  payments: StrapiPayment[];
  suppliers: StrapiSupplier[];
  supplies: StrapiSupply[];
  orders: StrapiOrder[];
}

type Row = Record<string, string | number | null>;

/** Strapi con SQLite guarda las fechas como milisegundos; otras versiones, como texto */
export function strapiDate(value: string | number | null): string {
  if (value === null) throw new Error('Fecha vacía en Strapi');
  const date = typeof value === 'number' || /^\d+$/.test(value) ? new Date(Number(value)) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Fecha inválida en Strapi: ${value}`);
  return date.toISOString();
}

const text = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined ? null : String(value);
const num = (value: string | number | null | undefined): number | null =>
  value === null || value === undefined ? null : Number(value);

class StrapiReader {
  constructor(private readonly db: Database) {}

  published(table: string): Row[] {
    return this.db.query<Row, []>(`SELECT * FROM ${table} WHERE published_at IS NOT NULL ORDER BY id`).all();
  }

  /** Destinos de cada origen de una tabla de enlace, en el orden en que se guardaron */
  links(table: string, source: string, target: string): Map<number, number[]> {
    const rows = this.db
      .query<{ s: number; t: number }, []>(`SELECT ${source} AS s, ${target} AS t FROM ${table} ORDER BY id`)
      .all();
    const map = new Map<number, number[]>();
    for (const { s, t } of rows) map.set(s, [...(map.get(s) ?? []), t]);
    return map;
  }

  /** Un solo destino por origen (relaciones a uno) */
  link(table: string, source: string, target: string): (id: number) => number | null {
    const map = this.links(table, source, target);
    return (id) => map.get(id)?.[0] ?? null;
  }

  /** Código (`name`) de un catálogo enlazado */
  lookup(table: string, source: string, target: string, catalog: string): (id: number) => string | null {
    const names = new Map(
      this.db.query<{ id: number; name: string }, []>(`SELECT id, name FROM ${catalog}`).all().map((r) => [r.id, r.name]),
    );
    const linked = this.link(table, source, target);
    return (id) => {
      const target = linked(id);
      return target === null ? null : (names.get(target) ?? null);
    };
  }

  photos(): Map<number, string> {
    const rows = this.db
      .query<{ product: number; url: string }, []>(
        `SELECT m.related_id AS product, f.url AS url
           FROM files_related_mph m JOIN files f ON f.id = m.file_id
          WHERE m.related_type = 'api::product.product' AND m.field = 'photo'
          ORDER BY m.id`,
      )
      .all();
    return new Map(rows.map((row) => [row.product, row.url]));
  }
}

function base(row: Row): StrapiRecord {
  return {
    id: Number(row.id),
    documentId: String(row.document_id),
    createdAt: strapiDate(row.created_at ?? null),
    updatedAt: strapiDate(row.updated_at ?? row.created_at ?? null),
  };
}

/** Todo lo publicado en Strapi, con las relaciones ya resueltas */
export function readStrapi(db: Database): StrapiData {
  const r = new StrapiReader(db);

  const accountCustomer = r.link('accounts_customer_lnk', 'account_id', 'customer_id');
  const accountState = r.lookup('accounts_state_lnk', 'account_id', 'account_state_id', 'account_states');

  const productState = r.lookup('products_state_lnk', 'product_id', 'product_state_id', 'product_states');
  const productCategory = r.lookup('products_category_lnk', 'product_id', 'product_category_id', 'product_categories');
  const productSubcategory = r.lookup(
    'products_subcategory_lnk',
    'product_id',
    'product_subcategory_id',
    'product_subcategories',
  );
  const productPromos = r.links('products_promos_lnk', 'product_id', 'promo_id');
  const photos = r.photos();

  const discounts = new Map(r.published('promo_discounts').map((row) => [Number(row.id), row]));
  const promoDiscounts = r.links('promo_discounts_promo_lnk', 'promo_discount_id', 'promo_id');
  const discountOfPromo = new Map<number, Row>();
  for (const [discountId, [promoId]] of promoDiscounts) {
    const discount = discounts.get(discountId);
    if (discount && promoId !== undefined && !discountOfPromo.has(promoId)) discountOfPromo.set(promoId, discount);
  }

  const eventCustomers = r.links('events_customers_lnk', 'event_id', 'customer_id');
  const eventProducts = r.links('events_products_lnk', 'event_id', 'product_id');

  const saleCustomer = r.link('sales_customer_lnk', 'sale_id', 'customer_id');
  const saleMethod = r.lookup('sales_method_lnk', 'sale_id', 'payment_method_id', 'payment_methods');
  const saleState = r.lookup('sales_state_lnk', 'sale_id', 'sale_state_id', 'sale_states');

  const detailProduct = r.link('product_details_product_lnk', 'product_detail_id', 'product_id');
  const detailSale = r.link('product_details_sale_lnk', 'product_detail_id', 'sale_id');
  const detailAccount = r.link('product_details_account_lnk', 'product_detail_id', 'account_id');
  const detailState = r.lookup(
    'product_details_state_lnk',
    'product_detail_id',
    'product_detail_state_id',
    'product_detail_states',
  );

  const paymentAccount = r.link('account_payments_account_lnk', 'account_payment_id', 'account_id');
  const paymentSale = r.link('account_payments_sale_lnk', 'account_payment_id', 'sale_id');
  const paymentMethod = r.lookup('account_payments_method_lnk', 'account_payment_id', 'payment_method_id', 'payment_methods');

  const supplierLocation = r.link('suppliers_location_lnk', 'supplier_id', 'location_id');
  const supplySupplier = r.link('supplies_supplier_lnk', 'supply_id', 'supplier_id');
  const supplyState = r.lookup('supplies_state_lnk', 'supply_id', 'supply_state_id', 'supply_states');
  const orderSupply = r.link('orders_supply_lnk', 'order_id', 'supply_id');

  return {
    users: r.published('up_users').map((row) => ({
      ...base(row),
      username: String(row.username),
      email: String(row.email),
      password: String(row.password),
      confirmed: Boolean(row.confirmed),
      blocked: Boolean(row.blocked),
    })),
    locations: r.published('locations').map((row) => ({
      ...base(row),
      name: String(row.name),
      label: String(row.label),
      description: text(row.description),
    })),
    customers: r.published('customers').map((row) => ({
      ...base(row),
      firstName: String(row.first_name),
      lastName: String(row.last_name),
      phone: text(row.phone),
      birthdate: text(row.birthdate),
      email: text(row.email),
      tastes: text(row.tastes),
    })),
    accounts: r.published('accounts').map((row) => {
      const id = Number(row.id);
      return {
        ...base(row),
        customerId: accountCustomer(id),
        state: accountState(id),
        amount: num(row.amount),
        currency: text(row.currency),
      };
    }),
    products: r.published('products').map((row) => {
      const id = Number(row.id);
      return {
        ...base(row),
        name: String(row.name),
        description: text(row.description),
        price: num(row.price),
        currency: text(row.currency),
        stock: num(row.stock),
        state: productState(id),
        category: productCategory(id),
        subcategory: productSubcategory(id),
        promoIds: productPromos.get(id) ?? [],
        photoUrl: photos.get(id) ?? null,
      };
    }),
    promos: r.published('promos').map((row) => {
      const discount = discountOfPromo.get(Number(row.id));
      return {
        ...base(row),
        name: String(row.name),
        description: text(row.description),
        validFrom: text(row.valid_from),
        validTo: text(row.valid_to),
        discount: discount ? { type: String(discount.type), value: Number(discount.value) } : null,
      };
    }),
    events: r.published('events').map((row) => ({
      ...base(row),
      name: String(row.name),
      description: text(row.description),
      validFrom: text(row.valid_from),
      validTo: text(row.valid_to),
      customerIds: eventCustomers.get(Number(row.id)) ?? [],
      productIds: eventProducts.get(Number(row.id)) ?? [],
    })),
    sales: r.published('sales').map((row) => {
      const id = Number(row.id);
      return {
        ...base(row),
        customerId: saleCustomer(id),
        method: saleMethod(id),
        state: saleState(id),
        amount: num(row.amount),
        adjustment: num(row.adjustment),
        currency: text(row.currency),
        description: text(row.description),
      };
    }),
    details: r.published('product_details').map((row) => {
      const id = Number(row.id);
      return {
        ...base(row),
        productId: detailProduct(id),
        saleId: detailSale(id),
        accountId: detailAccount(id),
        state: detailState(id),
        quantity: num(row.quantity),
        paidQuantity: num(row.paid_quantity),
      };
    }),
    payments: r.published('account_payments').map((row) => {
      const id = Number(row.id);
      return {
        ...base(row),
        accountId: paymentAccount(id),
        saleId: paymentSale(id),
        method: paymentMethod(id),
        amount: num(row.amount),
        currency: text(row.currency),
      };
    }),
    suppliers: r.published('suppliers').map((row) => ({
      ...base(row),
      name: String(row.name),
      phone: text(row.phone),
      email: text(row.email),
      offeredProducts: text(row.offered_products),
      ordersCount: num(row.orders_count),
      locationId: supplierLocation(Number(row.id)),
    })),
    supplies: r.published('supplies').map((row) => {
      const id = Number(row.id);
      return { ...base(row), name: String(row.name), stock: num(row.stock), state: supplyState(id), supplierId: supplySupplier(id) };
    }),
    orders: r.published('orders').map((row) => {
      const id = Number(row.id);
      return { ...base(row), supplyId: orderSupply(id), quantity: num(row.stock) };
    }),
  };
}
