import {
  ACCOUNT_STATES,
  PAYMENT_METHODS,
  PRODUCT_STATES,
  SALE_STATES,
  SUPPLY_STATES,
  type PaymentMethod,
} from '@/domain/catalog/states';
import type { PricingPromo } from '@/domain/pricing/pricing';
import { isDayKey } from '@/domain/shared/dates';
import type { IdGenerator } from '@/domain/shared/ports';
import { currencyOf, detailPricing, detailState, paidUnits, pricingPromo, toMinor } from './legacy-book';
import type {
  StrapiAccount,
  StrapiCustomer,
  StrapiData,
  StrapiDetail,
  StrapiProduct,
  StrapiRecord,
  StrapiSale,
} from './strapi-source';

/**
 * Plan de importación: las filas de la base nueva que salen de Strapi, en el
 * orden en que se insertan, más los avisos de lo que se limpió o cambió.
 *
 * Es puro: no lee ni escribe nada. Cada fila lleva `legacy_document_id` para
 * rastrear de qué registro de Strapi salió.
 */

export type SqlValue = string | number | null;
export type PlanRow = Record<string, SqlValue>;

/** Orden de inserción: cada tabla después de las que referencia */
export const IMPORT_TABLES = [
  'users',
  'locations',
  'customers',
  'accounts',
  'products',
  'promos',
  'product_promos',
  'events',
  'event_customers',
  'event_products',
  'sales',
  'product_details',
  'account_payments',
  'suppliers',
  'supplies',
  'orders',
] as const;

export type ImportTable = (typeof IMPORT_TABLES)[number];

/** Foto que hay que copiar de `public/uploads` de Strapi */
export interface PhotoJob {
  productId: string;
  productName: string;
  url: string;
}

/** Categorías y subcategorías que existen en la base nueva */
export interface CatalogCodes {
  categories: ReadonlySet<string>;
  /** subcategoría → categoría */
  subcategories: ReadonlyMap<string, string>;
}

export interface ImportPlan {
  rows: Record<ImportTable, PlanRow[]>;
  /** Registros publicados en Strapi que alimentan cada tabla nueva */
  sources: Record<ImportTable, number>;
  photos: PhotoJob[];
  warnings: string[];
}

export const fullName = (customer: StrapiCustomer) => `${customer.firstName} ${customer.lastName}`;
const blankToNull = (value: string | null) => (value === null || value.trim() === '' ? null : value);
const day = (record: StrapiRecord) => record.createdAt.slice(0, 10);

function stamps(record: StrapiRecord) {
  return { legacy_document_id: record.documentId, created_at: record.createdAt, updated_at: record.updatedAt };
}

/** Id nuevo de un registro de Strapi, si se migró */
function lookup(map: ReadonlyMap<number, string>, id: number | null): string | null {
  return id === null ? null : (map.get(id) ?? null);
}

class PlanBuilder {
  readonly rows = Object.fromEntries(IMPORT_TABLES.map((table) => [table, [] as PlanRow[]])) as Record<
    ImportTable,
    PlanRow[]
  >;
  readonly photos: PhotoJob[] = [];
  readonly warnings: string[] = [];

  private readonly locations = new Map<number, string>();
  private readonly customers = new Map<number, string>();
  private readonly accounts = new Map<number, string>();
  /** cliente de Strapi → cuenta nueva */
  private readonly accountOfCustomer = new Map<number, string>();
  private readonly promos = new Map<number, string>();
  private readonly promoByDocument = new Map<string, string>();
  private readonly pricingPromos = new Map<number, PricingPromo>();
  private readonly products = new Map<number, string>();
  private readonly sales = new Map<number, string>();
  private readonly suppliers = new Map<number, string>();
  private readonly supplies = new Map<number, string>();

  private readonly customerById: ReadonlyMap<number, StrapiCustomer>;
  private readonly accountById: ReadonlyMap<number, StrapiAccount>;
  private readonly productById: ReadonlyMap<number, StrapiProduct>;

  constructor(
    private readonly data: StrapiData,
    private readonly ids: IdGenerator,
    private readonly catalog: CatalogCodes,
  ) {
    this.customerById = new Map(data.customers.map((customer) => [customer.id, customer]));
    this.accountById = new Map(data.accounts.map((account) => [account.id, account]));
    this.productById = new Map(data.products.map((product) => [product.id, product]));
  }

  private warn(line: string): void {
    this.warnings.push(line);
  }

  private method(value: string | null, what: string): PaymentMethod {
    if (PAYMENT_METHODS.is(value)) return value;
    this.warn(`${what}: sin método de pago válido (${value ?? 'vacío'}); queda en efectivo.`);
    return 'CASH';
  }

  /** Vigencia válida para la base nueva; avisa y la abre si viene al revés */
  private validity(from: string | null, to: string | null, what: string) {
    const validFrom = isDayKey(from) ? from : null;
    const validTo = isDayKey(to) ? to : null;
    if (validFrom && validTo && validFrom > validTo) {
      this.warn(`${what}: la vigencia ${validFrom} – ${validTo} está al revés; queda sin fecha final.`);
      return { valid_from: validFrom, valid_to: null };
    }
    return { valid_from: validFrom, valid_to: validTo };
  }

  build(): this {
    this.addUsers();
    this.addLocations();
    this.addCustomers();
    this.addAccounts();
    this.addPromos();
    this.addProducts();
    this.addEvents();
    this.addSales();
    for (const detail of this.data.details) this.addDetail(detail);
    this.addPayments();
    this.addSuppliers();
    this.addSupplies();
    this.addOrders();
    return this;
  }

  private addUsers(): void {
    for (const user of this.data.users) {
      if (user.blocked || !user.confirmed) {
        this.warn(`Usuario ${user.email}: ${user.blocked ? 'bloqueado' : 'sin confirmar'} en Strapi, no se migra.`);
        continue;
      }
      this.rows.users.push({
        id: this.ids.next(),
        username: user.username,
        email: user.email,
        // bcrypt tal cual: `Bun.password.verify` lo acepta y se rehashea con argon2id al entrar
        password_hash: user.password,
        ...stamps(user),
      });
    }
  }

  private addLocations(): void {
    for (const location of this.data.locations) {
      const id = this.ids.next();
      this.locations.set(location.id, id);
      this.rows.locations.push({
        id,
        name: location.name,
        label: location.label,
        description: blankToNull(location.description),
        ...stamps(location),
      });
    }
  }

  private addCustomers(): void {
    for (const customer of this.data.customers) {
      if (!blankToNull(customer.phone)) {
        this.warn(`Cliente ${fullName(customer)}: sin teléfono, no se migra.`);
        continue;
      }
      const birthdate = blankToNull(customer.birthdate);
      const validBirthdate = isDayKey(birthdate) ? birthdate : null;
      if (birthdate && !validBirthdate) {
        this.warn(`Cliente ${fullName(customer)}: fecha de nacimiento inválida (${birthdate}); queda vacía.`);
      }
      const id = this.ids.next();
      this.customers.set(customer.id, id);
      this.rows.customers.push({
        id,
        first_name: customer.firstName,
        last_name: customer.lastName,
        phone: customer.phone,
        email: blankToNull(customer.email),
        birthdate: validBirthdate,
        tastes: blankToNull(customer.tastes),
        ...stamps(customer),
      });
    }
  }

  private addAccounts(): void {
    let orphans = 0;
    for (const account of this.data.accounts) {
      const customer = account.customerId === null ? undefined : this.customerById.get(account.customerId);
      const customerId = lookup(this.customers, account.customerId);
      if (!customer || !customerId) {
        orphans += 1;
        continue;
      }
      if (this.accountOfCustomer.has(customer.id)) {
        this.warn(`Cliente ${fullName(customer)}: tiene más de una cuenta; se migra solo la primera.`);
        continue;
      }
      const id = this.ids.next();
      this.accounts.set(account.id, id);
      this.accountOfCustomer.set(customer.id, id);
      this.rows.accounts.push({
        id,
        customer_id: customerId,
        // Proyección del libro: se recalcula después de importar
        state: ACCOUNT_STATES.is(account.state) ? account.state : 'FREE',
        currency: currencyOf(account.currency),
        ...stamps(account),
      });
    }
    if (orphans > 0) this.warn(`Cuentas: se omiten ${orphans} sin cliente.`);

    // En la base nueva todo cliente tiene cuenta
    for (const customer of this.data.customers) {
      const customerId = this.customers.get(customer.id);
      if (!customerId || this.accountOfCustomer.has(customer.id)) continue;
      this.warn(`Cliente ${fullName(customer)}: no tenía cuenta; se le abre una libre.`);
      const id = this.ids.next();
      this.accountOfCustomer.set(customer.id, id);
      this.rows.accounts.push({
        id,
        customer_id: customerId,
        state: 'FREE',
        currency: 'COP',
        legacy_document_id: null,
        created_at: customer.createdAt,
        updated_at: customer.updatedAt,
      });
    }
  }

  private addPromos(): void {
    for (const promo of this.data.promos) {
      const pricing = pricingPromo(promo);
      if (!pricing || (pricing.discountType === 'percentage' && pricing.discountValue > 100)) {
        this.warn(`Promoción "${promo.name}": sin descuento válido, no se migra.`);
        continue;
      }
      const id = this.ids.next();
      this.promos.set(promo.id, id);
      this.promoByDocument.set(promo.documentId, id);
      this.pricingPromos.set(promo.id, pricing);
      this.rows.promos.push({
        id,
        name: promo.name,
        description: promo.description ?? '',
        discount_type: pricing.discountType,
        discount_value: pricing.discountValue,
        ...this.validity(promo.validFrom, promo.validTo, `Promoción "${promo.name}"`),
        ...stamps(promo),
      });
    }
  }

  /** Categoría y subcategoría que existen en la base nueva y son coherentes entre sí */
  private categoryOf(product: StrapiProduct, what: string) {
    const category = product.category && this.catalog.categories.has(product.category) ? product.category : null;
    if (product.category && !category) {
      this.warn(`${what}: categoría desconocida (${product.category}); queda sin categoría.`);
    }
    const matches = category !== null && this.catalog.subcategories.get(product.subcategory ?? '') === category;
    const subcategory = matches ? product.subcategory : null;
    if (product.subcategory && !subcategory) {
      this.warn(`${what}: la subcategoría ${product.subcategory} no es de ${category ?? 'ninguna categoría'}; queda sin subcategoría.`);
    }
    return { category_code: category, subcategory_code: subcategory };
  }

  private addProducts(): void {
    for (const product of this.data.products) this.addProduct(product);
    const usd = this.data.products.filter((product) => currencyOf(product.currency) === 'USD').map((p) => p.name);
    if (usd.length > 0) {
      this.warn(
        `Productos en USD (${usd.length}): quedan en USD, que está desactivada; cámbiales el precio a COP. ${usd.join(', ')}.`,
      );
    }
  }

  private addProduct(product: StrapiProduct): void {
    const id = this.ids.next();
    this.products.set(product.id, id);
    const what = `Producto "${product.name}"`;
    const state = PRODUCT_STATES.is(product.state) ? product.state : 'STOCK';
    if (state !== product.state) this.warn(`${what}: sin estado válido (${product.state ?? 'vacío'}); queda con stock.`);
    const price = Math.max(0, product.price ?? 0);
    const { minor, exact } = toMinor(price);
    if (!exact) this.warn(`${what}: el precio ${price} se redondea a ${minor / 100}.`);
    this.rows.products.push({
      id,
      name: product.name,
      description: product.description ?? '',
      price_minor: minor,
      currency: currencyOf(product.currency),
      stock: Math.max(0, product.stock ?? 0),
      state,
      ...this.categoryOf(product, what),
      photo_key: null,
      ...stamps(product),
    });
    if (product.photoUrl) this.photos.push({ productId: id, productName: product.name, url: product.photoUrl });
    for (const promoId of new Set(product.promoIds)) {
      const promo = this.promos.get(promoId);
      if (promo) this.rows.product_promos.push({ product_id: id, promo_id: promo });
    }
  }

  private addEvents(): void {
    for (const event of this.data.events) {
      const id = this.ids.next();
      this.rows.events.push({
        id,
        name: event.name,
        description: event.description ?? '',
        ...this.validity(event.validFrom, event.validTo, `Evento "${event.name}"`),
        ...stamps(event),
      });
      for (const customer of new Set(event.customerIds.map((c) => this.customers.get(c)))) {
        if (customer) this.rows.event_customers.push({ event_id: id, customer_id: customer });
      }
      for (const product of new Set(event.productIds.map((p) => this.products.get(p)))) {
        if (product) this.rows.event_products.push({ event_id: id, product_id: product });
      }
    }
  }

  private addSales(): void {
    for (const sale of this.data.sales) {
      const what = `Venta del ${day(sale)}`;
      const customer = lookup(this.customers, sale.customerId);
      if (!customer) {
        this.warn(`${what}: sin cliente, no se migra (ni sus productos).`);
        continue;
      }
      const id = this.ids.next();
      this.sales.set(sale.id, id);
      this.rows.sales.push({
        id,
        customer_id: customer,
        method: this.method(sale.method, what),
        state: SALE_STATES.is(sale.state) ? sale.state : 'PAID',
        adjustment_minor: toMinor(sale.adjustment ?? 0).minor,
        currency: currencyOf(sale.currency),
        description: sale.description ?? '',
        ...stamps(sale),
      });
    }
  }

  /** Cliente dueño del detalle: el de su venta o el de la cuenta a la que se cargó */
  private ownerOf(detail: StrapiDetail): StrapiCustomer | undefined {
    const sale = this.data.sales.find((s) => s.id === detail.saleId);
    const customerId = sale?.customerId ?? this.accountById.get(detail.accountId ?? -1)?.customerId ?? null;
    return customerId === null ? undefined : this.customerById.get(customerId);
  }

  private addDetail(detail: StrapiDetail): void {
    const product = this.productById.get(detail.productId ?? -1);
    const sale = this.data.sales.find((s) => s.id === detail.saleId);
    const saleId = lookup(this.sales, detail.saleId);
    const accountId = lookup(this.accounts, detail.accountId);
    const quantity = detail.quantity ?? 0;
    const owner = this.ownerOf(detail);
    const what = `Detalle de "${product?.name ?? 'producto desconocido'}"${owner ? ` en la cuenta de ${fullName(owner)}` : ''}`;

    const missing = detailGap(product, quantity, saleId ?? accountId);
    if (missing || !product) {
      this.warn(`${what}: ${missing}, no se migra.`);
      return;
    }
    this.warnDetail(detail, what, sale, accountId);

    // El precio se fija como lo calculaba la app anterior: así los totales de hoy no cambian
    const pricing = detailPricing(detail, product, this.pricingPromos, sale?.createdAt ?? null);
    this.rows.product_details.push({
      id: this.ids.next(),
      product_id: this.products.get(product.id)!,
      sale_id: saleId,
      account_id: accountId,
      quantity,
      paid_quantity: paidUnits(detail),
      state: detailState(detail),
      list_price_minor: pricing.basePrice,
      unit_price_minor: pricing.finalPrice,
      currency: pricing.currency,
      promo_id: pricing.promo ? (this.promoByDocument.get(pricing.promo.id) ?? null) : null,
      ...stamps(detail),
    });
  }

  /** Avisos de un detalle que sí se migra, con lo que se corrige */
  private warnDetail(detail: StrapiDetail, what: string, sale: StrapiSale | undefined, accountId: string | null): void {
    const quantity = detail.quantity ?? 0;
    if ((detail.paidQuantity ?? 0) > quantity) {
      this.warn(`${what}: ${detail.paidQuantity} unidades pagadas de ${quantity}; se acota a ${quantity}.`);
    }
    if (!SALE_STATES.is(detail.state)) this.warn(`${what}: sin estado válido (${detail.state ?? 'vacío'}); queda pagado.`);
    const saleAccount = sale?.customerId == null ? undefined : this.accountOfCustomer.get(sale.customerId);
    if (accountId && saleAccount && saleAccount !== accountId) {
      this.warn(`${what}: está cargado a la cuenta de otro cliente distinto al de su venta.`);
    }
  }

  private addPayments(): void {
    for (const payment of this.data.payments) {
      const what = `Abono del ${day(payment)}`;
      const accountId = lookup(this.accounts, payment.accountId);
      const amount = payment.amount ?? 0;
      if (!accountId || !(amount > 0)) {
        this.warn(`${what}: ${accountId ? 'sin monto' : 'sin cuenta'}, no se migra.`);
        continue;
      }
      const saleId = lookup(this.sales, payment.saleId);
      if (payment.saleId !== null && saleId === null) {
        this.warn(`${what}: su venta no se migró; queda para los productos sueltos.`);
      }
      this.rows.account_payments.push({
        id: this.ids.next(),
        account_id: accountId,
        sale_id: saleId,
        method: this.method(payment.method, what),
        amount_minor: toMinor(amount).minor,
        currency: currencyOf(payment.currency),
        ...stamps(payment),
      });
    }
  }

  private addSuppliers(): void {
    const supplierOfSupply = new Map(this.data.supplies.map((supply) => [supply.id, supply.supplierId]));
    for (const supplier of this.data.suppliers) {
      const id = this.ids.next();
      this.suppliers.set(supplier.id, id);
      // El conteo ya no se guarda: se calcula de los pedidos
      const orders = this.data.orders.filter((order) => supplierOfSupply.get(order.supplyId ?? -1) === supplier.id).length;
      if (supplier.ordersCount !== null && supplier.ordersCount !== orders) {
        this.warn(`Proveedor "${supplier.name}": Strapi contaba ${supplier.ordersCount} pedidos y tiene ${orders}.`);
      }
      this.rows.suppliers.push({
        id,
        name: supplier.name,
        phone: blankToNull(supplier.phone),
        email: blankToNull(supplier.email),
        offered_products: supplier.offeredProducts ?? '',
        location_id: lookup(this.locations, supplier.locationId),
        ...stamps(supplier),
      });
    }
  }

  private addSupplies(): void {
    for (const supply of this.data.supplies) {
      const id = this.ids.next();
      this.supplies.set(supply.id, id);
      if (!SUPPLY_STATES.is(supply.state)) this.warn(`Insumo "${supply.name}": sin estado válido; queda con stock.`);
      this.rows.supplies.push({
        id,
        name: supply.name,
        stock: Math.max(0, supply.stock ?? 0),
        state: SUPPLY_STATES.is(supply.state) ? supply.state : 'STOCK',
        supplier_id: lookup(this.suppliers, supply.supplierId),
        ...stamps(supply),
      });
    }
  }

  private addOrders(): void {
    for (const order of this.data.orders) {
      const supplyId = lookup(this.supplies, order.supplyId);
      const quantity = order.quantity ?? 0;
      if (!supplyId || !(quantity > 0)) {
        this.warn(`Pedido del ${day(order)}: ${supplyId ? 'sin cantidad' : 'sin insumo'}, no se migra.`);
        continue;
      }
      this.rows.orders.push({ id: this.ids.next(), supply_id: supplyId, quantity, ...stamps(order) });
    }
  }
}

/** Registros publicados en Strapi que alimentan cada tabla nueva */
function sourceCounts(data: StrapiData): Record<ImportTable, number> {
  const distinct = (lists: number[][]) => lists.reduce((total, list) => total + new Set(list).size, 0);
  return {
    users: data.users.length,
    locations: data.locations.length,
    customers: data.customers.length,
    accounts: data.accounts.length,
    products: data.products.length,
    promos: data.promos.length,
    product_promos: distinct(data.products.map((product) => product.promoIds)),
    events: data.events.length,
    event_customers: distinct(data.events.map((event) => event.customerIds)),
    event_products: distinct(data.events.map((event) => event.productIds)),
    sales: data.sales.length,
    product_details: data.details.length,
    account_payments: data.payments.length,
    suppliers: data.suppliers.length,
    supplies: data.supplies.length,
    orders: data.orders.length,
  };
}

/** Por qué un detalle no se puede migrar; `null` si se puede */
function detailGap(product: StrapiProduct | undefined, quantity: number, owner: string | null): string | null {
  if (!product) return 'sin producto';
  if (quantity <= 0) return 'sin cantidad';
  if (owner === null) return 'sin venta ni cuenta';
  return null;
}

export function buildImportPlan(data: StrapiData, ids: IdGenerator, catalog: CatalogCodes): ImportPlan {
  const { rows, photos, warnings } = new PlanBuilder(data, ids, catalog).build();
  return { rows, sources: sourceCounts(data), photos, warnings };
}
