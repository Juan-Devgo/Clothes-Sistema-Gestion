/**
 * Oráculo: `getDashboardDataAction` de la app anterior (`clothes/actions/dashboard.ts`)
 * portado tal cual, pero leyendo las filas crudas de SQLite en vez de Strapi.
 *
 * Suma en memoria, registro por registro, como lo hacía Next. Los tests del
 * panel comparan su resultado con el de las agregaciones SQL sobre los mismos
 * datos: si coinciden, el panel nuevo da las mismas cifras que el viejo.
 *
 * Diferencias deliberadas con el original, todas de presentación:
 *   - la hora local es la de Colombia (el original usaba la del servidor);
 *   - los empates de las listas ordenadas se desempatan por nombre (el original
 *     dependía del orden en que Strapi devolvía las filas);
 *   - el saldo de la cuenta (`amount` en Strapi) es el que da su libro.
 */
import type { Container } from '@/container';
import type { CurrencyCode } from '@/domain/shared/money';
import { ACCOUNT_STATES, PAYMENT_METHODS, PRODUCT_STATES, SALE_STATES, SUPPLY_STATES } from '@/domain/catalog/states';
import type { TestDatabase } from './engines';

type Range = 'today' | 'week' | 'month' | 'semester' | 'year';

export interface LegacyParams {
  range: Range;
  currency: CurrencyCode;
  stockLowThreshold: number;
}

const OFFSET_MS = -5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Fecha "local" (Colombia): sus campos UTC son la hora de pared */
const local = (d: Date) => new Date(d.getTime() + OFFSET_MS);
const fromLocal = (d: Date) => new Date(d.getTime() - OFFSET_MS);

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

function getWindow(range: Range, now: Date) {
  const end = now;
  const start = local(end);
  switch (range) {
    case 'today':
      start.setUTCHours(0, 0, 0, 0);
      break;
    case 'week':
      start.setUTCDate(start.getUTCDate() - 7);
      break;
    case 'month':
      start.setUTCDate(start.getUTCDate() - 30);
      break;
    case 'semester':
      start.setUTCMonth(start.getUTCMonth() - 6);
      break;
    case 'year':
      start.setUTCFullYear(start.getUTCFullYear() - 1);
      break;
  }
  const startAt = fromLocal(start);
  const shiftMs = range === 'today' ? DAY_MS : end.getTime() - startAt.getTime();
  return {
    start: startAt,
    end,
    prevStart: new Date(startAt.getTime() - shiftMs),
    prevEnd: new Date(end.getTime() - shiftMs),
  };
}

function getBucketKey(utc: Date, range: Range): string {
  const d = local(utc);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (range === 'today') return `${String(d.getUTCHours()).padStart(2, '0')}:00`;
  if (range === 'year' || range === 'semester') return `${yyyy}-${mm}`;
  return `${yyyy}-${mm}-${dd}`;
}

function buildEmptyBuckets(window: { start: Date; end: Date }, range: Range): string[] {
  const buckets: string[] = [];
  const cursor = local(window.start);
  const end = local(window.end);
  if (range === 'today') {
    cursor.setUTCMinutes(0, 0, 0);
    while (cursor <= end) {
      buckets.push(getBucketKey(fromLocal(cursor), range));
      cursor.setUTCHours(cursor.getUTCHours() + 1);
    }
    return buckets;
  }
  if (range === 'year' || range === 'semester') {
    cursor.setUTCDate(1);
    cursor.setUTCHours(0, 0, 0, 0);
    while (cursor <= end) {
      buckets.push(getBucketKey(fromLocal(cursor), range));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return buckets;
  }
  cursor.setUTCHours(0, 0, 0, 0);
  while (cursor <= end) {
    buckets.push(getBucketKey(fromLocal(cursor), range));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return buckets;
}

const inWindow = (d: Date, start: Date, end: Date) => d.getTime() >= start.getTime() && d.getTime() <= end.getTime();

/** Día local `YYYY-MM-DD` */
const toDayKey = (d: Date) => local(d).toISOString().slice(0, 10);

const isValidRangeOn = (from: string | null, to: string | null, today: string) =>
  !(from && today < from) && !(to && today > to);
const isUpcoming = (from: string | null, today: string) => (from ? today < from : false);
const isExpired = (to: string | null, today: string) => (to ? today > to : false);

function computeAge(birthdate: string, today: string): number | null {
  const [y, m, d] = birthdate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  let age = ty - y;
  if (tm - m < 0 || (tm === m && td < d)) age--;
  return age >= 0 ? age : null;
}

interface Row {
  [key: string]: string | number | null;
}

const all = (db: TestDatabase, sql: string) => db.query<Row>(sql);

export async function legacyDashboard(db: TestDatabase, c: Container, now: Date, params: LegacyParams) {
  const window = getWindow(params.range, now);
  const today = toDayKey(now);

  const details = await all(db, 'SELECT * FROM product_details');
  const products = await all(
    db,
    'SELECT p.*, c.label AS category_label FROM products p LEFT JOIN product_categories c ON c.code = p.category_code',
  );
  const productById = new Map(products.map((p) => [p.id, p]));
  const sales = (await all(db, 'SELECT * FROM sales')).map((s) => {
    const own = details.filter((d) => d.sale_id === s.id);
    const amount =
      Number(s.adjustment_minor) + own.reduce((t, d) => t + Number(d.unit_price_minor) * Number(d.quantity), 0);
    return Object.assign(s, { amount, details: own });
  });
  const accounts: (Row & { amount: number })[] = [];
  for (const a of await all(db, 'SELECT * FROM accounts')) {
    accounts.push(Object.assign(a, { amount: (await c.accounts.get.execute(String(a.id))).balance }));
  }
  const customers = (await all(db, 'SELECT * FROM customers')).map((cu) =>
    Object.assign(cu, { account: accounts.find((a) => a.customer_id === cu.id) ?? null }),
  );
  const eventCustomers = await all(db, 'SELECT * FROM event_customers');
  const eventProducts = await all(db, 'SELECT * FROM event_products');
  const payments = await all(db, 'SELECT * FROM account_payments');
  const promos = await all(db, 'SELECT * FROM promos');
  const productPromos = await all(db, 'SELECT * FROM product_promos');
  const events = await all(db, 'SELECT * FROM events');
  const orders = await all(db, 'SELECT * FROM orders');
  const supplies = await all(db, 'SELECT * FROM supplies');
  const suppliers = (await all(db, 'SELECT * FROM suppliers')).map((s) =>
    Object.assign(s, {
      orders_count: orders.filter((o) => supplies.some((su) => su.id === o.supply_id && su.supplier_id === s.id)).length,
    }),
  );

  const date = (row: Row) => new Date(String(row.created_at));
  const salesInCurrency = sales.filter((s) => s.currency === params.currency);

  // ─── KPI ───
  let currentRevenue = 0;
  let previousRevenue = 0;
  for (const s of salesInCurrency) {
    const d = date(s);
    if (inWindow(d, window.start, window.end)) currentRevenue += s.amount;
    else if (inWindow(d, window.prevStart, window.prevEnd)) previousRevenue += s.amount;
  }
  const pendingBalance = accounts
    .filter((a) => a.currency === params.currency && a.amount > 0)
    .reduce((sum, a) => sum + a.amount, 0);
  const stockUnits = products.reduce((sum, p) => sum + Number(p.stock), 0);
  const activePromos = promos.filter((p) => isValidRangeOn(p.valid_from as never, p.valid_to as never, today)).length;
  const activeEvents = events.filter((e) => isValidRangeOn(e.valid_from as never, e.valid_to as never, today)).length;

  // ─── Tendencia ───
  const trendBuckets = buildEmptyBuckets(window, params.range);
  const trendMap = new Map(trendBuckets.map((b) => [b, { revenue: 0, count: 0 }]));
  for (const s of salesInCurrency) {
    const d = date(s);
    if (!inWindow(d, window.start, window.end)) continue;
    const slot = trendMap.get(getBucketKey(d, params.range));
    if (slot) {
      slot.revenue += s.amount;
      slot.count += 1;
    }
  }
  const trend = trendBuckets.map((bucket) => ({ bucket, ...trendMap.get(bucket)! }));

  // ─── Top de productos ───
  const stats = new Map<string, { name: string; quantity: number; revenue: number; category: string | undefined }>();
  for (const s of salesInCurrency) {
    if (!inWindow(date(s), window.start, window.end)) continue;
    for (const pd of s.details) {
      const prod = productById.get(pd.product_id)!;
      const stat = stats.get(String(prod.id)) ?? {
        name: String(prod.name),
        quantity: 0,
        revenue: 0,
        category: (prod.category_label as string | null) ?? undefined,
      };
      stat.quantity += Number(pd.quantity);
      stat.revenue += Number(pd.unit_price_minor) * Number(pd.quantity);
      stats.set(String(prod.id), stat);
    }
  }
  const topProducts = [...stats.entries()]
    .map(([documentId, stat]) => ({ documentId, ...stat }))
    .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue || byName(a, b))
    .slice(0, 5);

  // ─── Por método y estado ───
  const methodMap = new Map<string, number>();
  const saleStateMap = new Map<string, number>();
  for (const s of salesInCurrency) {
    if (!inWindow(date(s), window.start, window.end)) continue;
    const method = PAYMENT_METHODS.entries[s.method as 'CASH'].label;
    methodMap.set(method, (methodMap.get(method) ?? 0) + s.amount);
    const state = SALE_STATES.entries[s.state as 'PAID'].label;
    saleStateMap.set(state, (saleStateMap.get(state) ?? 0) + 1);
  }

  // ─── Cifras rápidas ───
  const todayStart = local(now);
  todayStart.setUTCHours(0, 0, 0, 0);
  const startOfToday = fromLocal(todayStart);
  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);
  let todayRevenue = 0;
  let weekRevenue = 0;
  let monthRevenue = 0;
  let inWindowCount = 0;
  let inWindowSum = 0;
  for (const s of salesInCurrency) {
    const d = date(s);
    if (d >= startOfToday) todayRevenue += s.amount;
    if (d >= sevenDaysAgo) weekRevenue += s.amount;
    if (d >= thirtyDaysAgo) monthRevenue += s.amount;
    if (inWindow(d, window.start, window.end)) {
      inWindowCount += 1;
      inWindowSum += s.amount;
    }
  }
  const avgTicket = inWindowCount > 0 ? inWindowSum / inWindowCount : 0;

  // ─── Clientes ───
  const newInRange = customers.filter((cu) => inWindow(date(cu), window.start, window.end)).length;
  const withOpenAccount = customers.filter(
    (cu) => cu.account && (cu.account.amount > 0 || String(cu.account.state).toUpperCase() !== 'FREE'),
  ).length;
  const withEvents = customers.filter((cu) => eventCustomers.some((ec) => ec.customer_id === cu.id)).length;

  const ageBuckets = [
    { label: '<18', min: 0, max: 17 },
    { label: '18-25', min: 18, max: 25 },
    { label: '26-35', min: 26, max: 35 },
    { label: '36-50', min: 36, max: 50 },
    { label: '51+', min: 51, max: 200 },
  ];
  const ageDistribution = ageBuckets.map((b) => ({ label: b.label, count: 0 }));
  for (const cu of customers) {
    if (!cu.birthdate) continue;
    const age = computeAge(String(cu.birthdate), today);
    if (age == null) continue;
    const idx = ageBuckets.findIndex((b) => age >= b.min && age <= b.max);
    if (idx >= 0) ageDistribution[idx]!.count += 1;
  }
  const upcomingBirthdays = customers
    .filter((cu) => cu.birthdate && String(cu.birthdate).slice(5, 7) === today.slice(5, 7))
    .map((cu) => ({
      documentId: String(cu.id),
      fullName: `${cu.first_name} ${cu.last_name}`.trim(),
      birthdate: String(cu.birthdate),
      age: computeAge(String(cu.birthdate), today) ?? 0,
    }))
    .sort((a, b) => a.birthdate.slice(8).localeCompare(b.birthdate.slice(8)) || a.fullName.localeCompare(b.fullName))
    .slice(0, 10);

  // ─── Productos ───
  const inventoryValue = products
    .filter((p) => p.currency === params.currency)
    .reduce((sum, p) => sum + Number(p.price_minor) * Number(p.stock), 0);
  const count = <T>(items: T[], labelOf: (item: T) => string) => {
    const map = new Map<string, number>();
    for (const item of items) map.set(labelOf(item), (map.get(labelOf(item)) ?? 0) + 1);
    return [...map.entries()].map(([label, n]) => ({ label, count: n }));
  };
  const productsByCategory = count(products, (p) => (p.category_label as string | null) || 'Sin categoría');
  const productsByState = count(products, (p) => PRODUCT_STATES.entries[p.state as 'STOCK'].label);
  const lowStock = products
    .filter((p) => Number(p.stock) <= params.stockLowThreshold)
    .map((p) => ({
      documentId: String(p.id),
      name: String(p.name),
      stock: Number(p.stock),
      category: (p.category_label as string | null) ?? undefined,
    }))
    .sort((a, b) => a.stock - b.stock || byName(a, b))
    .slice(0, 8);
  const outOfStockCount = products.filter((p) => Number(p.stock) === 0).length;

  // ─── Cuentas ───
  const accountsByState = count(accounts, (a) => ACCOUNT_STATES.entries[a.state as 'FREE'].label);
  let paymentsInRange = 0;
  let paymentsCount = 0;
  for (const p of payments) {
    if (p.currency !== params.currency) continue;
    if (inWindow(date(p), window.start, window.end)) {
      paymentsInRange += Number(p.amount_minor);
      paymentsCount += 1;
    }
  }
  const productsInAccount = details.filter((pd) => pd.account_id != null).length;
  const productsSold = details.filter((pd) => pd.account_id == null && pd.sale_id != null).length;

  // ─── Promociones ───
  const livePromos = promos.filter((p) => isValidRangeOn(p.valid_from as never, p.valid_to as never, today));
  const productsCovered = new Set(
    productPromos.filter((pp) => livePromos.some((p) => p.id === pp.promo_id)).map((pp) => pp.product_id),
  );
  const avg = (values: number[]) => (values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0);
  const discounts = (type: string) => livePromos.filter((p) => p.discount_type === type).map((p) => Number(p.discount_value));
  const upcomingList = (items: Row[]) =>
    items
      .filter((i) => !isExpired(i.valid_to as never, today))
      .map((i) => ({
        documentId: String(i.id),
        name: String(i.name),
        validFrom: i.valid_from as string | null,
        validTo: i.valid_to as string | null,
      }))
      .sort((a, b) => (a.validFrom ?? today).localeCompare(b.validFrom ?? today) || byName(a, b))
      .slice(0, 5);

  // ─── Proveedores ───
  const topSuppliers = [...suppliers]
    .sort((a, b) => b.orders_count - a.orders_count || String(a.name).localeCompare(String(b.name)))
    .slice(0, 5)
    .map((s) => ({ documentId: String(s.id), name: String(s.name), ordersCount: s.orders_count }));

  return {
    params,
    availableCurrencies: ['COP'] as CurrencyCode[],
    kpis: {
      revenue: { current: currentRevenue, previous: previousRevenue },
      pendingBalance,
      activeCustomers: customers.length,
      stockUnits,
      activePromos,
      activeEvents,
    },
    sales: {
      trend,
      topProducts,
      byMethod: [...methodMap.entries()].map(([label, revenue]) => ({ label, revenue })),
      byState: [...saleStateMap.entries()].map(([label, n]) => ({ label, count: n })),
      todayRevenue,
      weekRevenue,
      monthRevenue,
      avgTicket,
      totalCount: inWindowCount,
    },
    customers: {
      total: customers.length,
      newInRange,
      withOpenAccount,
      withEvents,
      ageDistribution,
      upcomingBirthdays,
    },
    products: {
      total: products.length,
      inventoryValue,
      byCategory: productsByCategory,
      byState: productsByState,
      outOfStockCount,
      lowStock,
    },
    accounts: {
      totalDebt: pendingBalance,
      paymentsInRange,
      paymentsCount,
      productsInAccount,
      productsSold,
      byState: accountsByState,
    },
    promos: {
      active: activePromos,
      expired: promos.filter((p) => isExpired(p.valid_to as never, today)).length,
      upcoming: promos.filter((p) => isUpcoming(p.valid_from as never, today)).length,
      productsCovered: productsCovered.size,
      avgDiscountPercentage: avg(discounts('percentage')),
      avgDiscountFixed: avg(discounts('fixed')),
      upcomingList: upcomingList(promos),
    },
    events: {
      active: activeEvents,
      upcoming: events.filter((e) => isUpcoming(e.valid_from as never, today)).length,
      customersInvited: new Set(eventCustomers.map((ec) => ec.customer_id)).size,
      productsLinked: new Set(eventProducts.map((ep) => ep.product_id)).size,
      upcomingList: upcomingList(events),
    },
    suppliers: {
      total: suppliers.length,
      topByOrders: topSuppliers,
      suppliesByState: count(supplies, (s) => SUPPLY_STATES.entries[s.state as 'STOCK'].label),
      lowStockSupplies: supplies.filter((s) => Number(s.stock) <= params.stockLowThreshold).length,
      totalSupplies: supplies.length,
    },
  };
}

export type LegacyDashboard = Awaited<ReturnType<typeof legacyDashboard>>;
