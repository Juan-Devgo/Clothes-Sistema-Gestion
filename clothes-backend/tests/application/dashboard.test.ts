import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Container } from '@/container';
import { DASHBOARD_RANGES, type DashboardData } from '@/domain/dashboard/dashboard';
import { describeEachEngine, type TestDatabase } from '../support/engines';
import { asyncFieldErrorsOf } from '../support/errors';
import type { FixedClock } from '../support/fakes';
import { legacyDashboard } from '../support/legacy-dashboard';
import { createTestContainer } from '../support/test-app';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

let c: Container;
let db: TestDatabase;
let clock: FixedClock;
let now: Date;

/** Ejecuta `work` con el reloj `ago` milisegundos atrás, hasta que termine */
async function at<T>(ago: number, work: () => Promise<T>): Promise<T> {
  clock.advance(-ago);
  try {
    return await work();
  } finally {
    clock.advance(ago);
  }
}

/**
 * Un negocio con movimientos repartidos en dos años: ventas de contado y
 * fiadas, abonos, promociones y eventos en todos los estados de vigencia,
 * inventario bajo y proveedores con pedidos. Ahora son las 10 a.m. en Colombia.
 */
async function seed(): Promise<void> {
  const customer = (firstName: string, phone: string, birthdate: string | null, ago: number) =>
    at(ago, () => c.customers.create.execute({ firstName, lastName: 'Prueba', phone, birthdate }));

  const ana = await customer('Ana', '+573000000001', '1990-07-15', 400 * DAY);
  const beto = await customer('Beto', '+573000000002', '2010-07-01', 200 * DAY);
  const carla = await customer('Carla', '+573000000003', '1960-12-31', 20 * DAY);
  const dani = await customer('Dani', '+573000000004', null, 3 * HOUR);
  const eva = await customer('Eva', '+573000000005', '2000-07-02', 2 * DAY);
  await customer('Fede', '+573000000006', '2030-01-01', 5 * DAY);

  const product = async (name: string, priceMinor: number, stock: number, categoryCode: string | null) =>
    (await at(500 * DAY, () => c.products.create.execute({ name, priceMinor, stock, categoryCode }))).id;

  const blusa = await product('Blusa', 5_000_000, 3, 'CLOTHES');
  const jean = await product('Jean', 8_000_000, 0, 'CLOTHES');
  const botas = await product('Botas', 12_000_000, 10, 'SHOES');
  const anillo = await product('Anillo', 3_000_000, 2, null);
  const reloj = await product('Reloj', 20_000_000, 7, 'WATCHES');

  // Un producto en dólares (datos viejos): no entra en el valor del inventario en COP
  await db.query(
    `INSERT INTO products (id, name, price_minor, currency, stock, state, created_at, updated_at)
     VALUES ('usd-1', 'Perfume', 4999, 'USD', 4, 'STOCK', :now, :now)`,
    { now: now.toISOString() },
  );

  const promo = (name: string, discountType: 'percentage' | 'fixed', discountValue: number, validFrom: string, validTo: string, productIds: string[]) =>
    at(450 * DAY, () => c.promos.create.execute({ name, discountType, discountValue, validFrom, validTo, productIds }));

  await promo('Madres', 'percentage', 20, '2026-06-01', '2026-07-31', [blusa, jean]);
  // Sin inicio (datos viejos): la creación exige las dos fechas, la base no
  await db.query(
    `INSERT INTO promos (id, name, discount_type, discount_value, valid_from, valid_to, created_at, updated_at)
     VALUES ('promo-abierta', 'Botas', 'fixed', 1000000, NULL, '2026-12-31', :now, :now)`,
    { now: now.toISOString() },
  );
  await db.query(`INSERT INTO product_promos (product_id, promo_id) VALUES (:botas, 'promo-abierta')`, { botas });
  await promo('Enero', 'percentage', 50, '2026-01-01', '2026-03-01', [anillo]);
  await promo('Agosto', 'percentage', 10, '2026-08-01', '2026-08-31', [reloj]);
  await promo('Hoy', 'percentage', 15, '2026-07-01', '2026-07-01', [blusa]);

  type Item = { productId: string; quantity: number; state?: string };
  const sell = (ago: number, customerId: string, method: string, items: Item[], adjustmentMinor = 0) =>
    at(ago, async () => (await c.sales.create.execute({ customerId, method, items, adjustmentMinor })).sale);

  await sell(2 * HOUR, ana.id, 'CASH', [{ productId: blusa, quantity: 2 }]);
  // 23:00 de ayer en Colombia (04:00 UTC de hoy): no es de hoy
  await sell(11 * HOUR, beto.id, 'NEQUI', [{ productId: botas, quantity: 1 }], -500_000);
  await sell(26 * HOUR, carla.id, 'DAVIPLATA', [{ productId: anillo, quantity: 3 }]);
  const fiada = await sell(3 * DAY, eva.id, 'ADDI', [
    { productId: reloj, quantity: 1, state: 'CREDIT' },
    { productId: blusa, quantity: 1 },
  ]);
  await sell(7 * DAY - HOUR, ana.id, 'CASH', [{ productId: jean, quantity: 1 }]);
  await sell(8 * DAY, beto.id, 'SISTECREDITO', [{ productId: botas, quantity: 2 }], 1_000_000);
  const separada = await sell(20 * DAY, carla.id, 'CASH', [{ productId: jean, quantity: 2, state: 'SEPARATE' }]);
  await sell(29 * DAY, ana.id, 'NEQUI', [{ productId: reloj, quantity: 1 }]);
  await sell(31 * DAY, ana.id, 'CASH', [{ productId: anillo, quantity: 1 }]);
  await sell(45 * DAY, beto.id, 'CASH', [{ productId: blusa, quantity: 4 }]);
  await sell(100 * DAY, carla.id, 'ADDI', [{ productId: botas, quantity: 1 }]);
  await sell(170 * DAY, ana.id, 'CASH', [{ productId: reloj, quantity: 2 }]);
  await sell(200 * DAY, beto.id, 'NEQUI', [{ productId: jean, quantity: 1 }]);
  await sell(300 * DAY, ana.id, 'CASH', [{ productId: anillo, quantity: 5 }]);
  await sell(364 * DAY, beto.id, 'CASH', [{ productId: blusa, quantity: 1 }]);
  await sell(400 * DAY, ana.id, 'DAVIPLATA', [{ productId: botas, quantity: 3 }]);
  await sell(500 * DAY, ana.id, 'CASH', [{ productId: reloj, quantity: 1 }]);

  const pay = (ago: number, accountId: string, saleId: string, amountMinor: number) =>
    at(ago, () => c.payments.create.execute(accountId, { amountMinor, method: 'CASH', saleId }));

  await pay(HOUR, eva.account!.id, fiada.id, 5_000_000);
  await pay(10 * DAY, carla.account!.id, separada.id, 3_000_000);
  await pay(2 * DAY, carla.account!.id, separada.id, 1_000_000);

  // Producto cargado directo a la cuenta, con su venta
  await at(5 * HOUR, () => c.details.add.execute(eva.account!.id, { saleId: fiada.id, items: [{ productId: anillo, quantity: 1, state: 'CREDIT' }] }));

  const event = async (name: string, validFrom: string, validTo: string) =>
    (await at(600 * DAY, () => c.events.create.execute({ name, description: 'Evento de prueba', validFrom, validTo }))).id;

  const feria = await event('Feria', '2026-06-25', '2026-07-05');
  const lanzamiento = await event('Lanzamiento', '2026-07-10', '2026-07-12');
  await event('Navidad', '2025-12-20', '2025-12-24');
  await db.query(
    `INSERT INTO events (id, name, valid_from, valid_to, created_at, updated_at)
     VALUES ('evento-abierto', 'Permanente', NULL, NULL, :now, :now)`,
    { now: now.toISOString() },
  );
  const link = (table: string, column: string, eventId: string, id: string) =>
    db.query(`INSERT INTO ${table} (event_id, ${column}) VALUES (:eventId, :id)`, { eventId, id });
  await link('event_customers', 'customer_id', feria, ana.id);
  await link('event_customers', 'customer_id', lanzamiento, ana.id);
  await link('event_customers', 'customer_id', lanzamiento, beto.id);
  await link('event_products', 'product_id', feria, blusa);
  await link('event_products', 'product_id', lanzamiento, blusa);
  await link('event_products', 'product_id', lanzamiento, reloj);

  const telas = (await c.suppliers.create.execute({ name: 'Telas', offeredProducts: 'Telas' })).id;
  const hilos = (await c.suppliers.create.execute({ name: 'Hilos', offeredProducts: 'Hilos' })).id;
  await c.suppliers.create.execute({ name: 'Botones', offeredProducts: 'Botones' });
  const lino = (await c.supplies.create.execute({ name: 'Lino', state: 'STOCK', stock: 20, supplierId: telas })).id;
  const seda = (await c.supplies.create.execute({ name: 'Seda', state: 'NO_STOCK', stock: 0, supplierId: telas })).id;
  const hilo = (await c.supplies.create.execute({ name: 'Hilo', state: 'STOCK', stock: 4, supplierId: hilos })).id;
  await c.supplies.create.execute({ name: 'Cierre', state: 'RETIRED', stock: 5 });
  for (const supplyId of [lino, lino, seda, hilo]) await c.orders.create.execute(supplyId, { quantity: 1 });

  void dani;
}


const byLabel = <T extends { label: string }>(rows: T[]) => [...rows].sort((a, b) => a.label.localeCompare(b.label));

/** La respuesta nueva con los nombres y la forma de la vieja (`documentId`, montos sin sufijo) */
function legacyShape(data: DashboardData) {
  const withoutCode = <T extends { code: string; label: string; count: number }>(rows: T[]) =>
    byLabel(rows.map(({ label, count }) => ({ label, count })));
  const upcoming = (rows: DashboardData['promos']['upcomingList']) =>
    rows.map(({ id, ...rest }) => ({ documentId: id, ...rest }));
  const category = (value: string | null) => value ?? undefined;

  return {
    params: data.params,
    availableCurrencies: data.availableCurrencies,
    kpis: {
      revenue: data.kpis.revenueMinor,
      pendingBalance: data.kpis.pendingBalanceMinor,
      activeCustomers: data.kpis.activeCustomers,
      stockUnits: data.kpis.stockUnits,
      activePromos: data.kpis.activePromos,
      activeEvents: data.kpis.activeEvents,
    },
    sales: {
      trend: data.sales.trend.map(({ bucket, revenueMinor, count }) => ({ bucket, revenue: revenueMinor, count })),
      topProducts: data.sales.topProducts.map(({ id, name, quantity, revenueMinor, category: cat }) => ({
        documentId: id,
        name,
        quantity,
        revenue: revenueMinor,
        category: category(cat),
      })),
      byMethod: byLabel(data.sales.byMethod.map(({ label, revenueMinor }) => ({ label, revenue: revenueMinor }))),
      byState: withoutCode(data.sales.byState),
      todayRevenue: data.sales.todayRevenueMinor,
      weekRevenue: data.sales.weekRevenueMinor,
      monthRevenue: data.sales.monthRevenueMinor,
      avgTicket: data.sales.avgTicketMinor,
      totalCount: data.sales.totalCount,
    },
    customers: {
      ...data.customers,
      upcomingBirthdays: data.customers.upcomingBirthdays.map(({ id, ...rest }) => ({ documentId: id, ...rest })),
    },
    products: {
      total: data.products.total,
      inventoryValue: data.products.inventoryValueMinor,
      byCategory: byLabel(data.products.byCategory),
      byState: withoutCode(data.products.byState),
      outOfStockCount: data.products.outOfStockCount,
      lowStock: data.products.lowStock.map(({ id, category: cat, ...rest }) => ({
        documentId: id,
        ...rest,
        category: category(cat),
      })),
    },
    accounts: {
      totalDebt: data.accounts.totalDebtMinor,
      paymentsInRange: data.accounts.paymentsInRangeMinor,
      paymentsCount: data.accounts.paymentsCount,
      productsInAccount: data.accounts.productsInAccount,
      productsSold: data.accounts.productsSold,
      byState: withoutCode(data.accounts.byState),
    },
    promos: {
      active: data.promos.active,
      expired: data.promos.expired,
      upcoming: data.promos.upcoming,
      productsCovered: data.promos.productsCovered,
      avgDiscountPercentage: data.promos.avgDiscountPercentage,
      avgDiscountFixed: data.promos.avgDiscountFixedMinor,
      upcomingList: upcoming(data.promos.upcomingList),
    },
    events: { ...data.events, upcomingList: upcoming(data.events.upcomingList) },
    suppliers: {
      total: data.suppliers.total,
      topByOrders: data.suppliers.topByOrders.map(({ id, ...rest }) => ({ documentId: id, ...rest })),
      suppliesByState: withoutCode(data.suppliers.suppliesByState),
      lowStockSupplies: data.suppliers.lowStockSupplies,
      totalSupplies: data.suppliers.totalSupplies,
    },
  };
}

/** El oráculo con las listas sin orden propio ordenadas y los promedios redondeados como la API */
async function expected(range: (typeof DASHBOARD_RANGES)[number], stockLowThreshold = 5) {
  const old = await legacyDashboard(db, c, now, { range, currency: 'COP', stockLowThreshold });
  return {
    ...old,
    sales: {
      ...old.sales,
      byMethod: byLabel(old.sales.byMethod),
      byState: byLabel(old.sales.byState),
      avgTicket: Math.round(old.sales.avgTicket),
    },
    products: { ...old.products, byCategory: byLabel(old.products.byCategory), byState: byLabel(old.products.byState) },
    accounts: { ...old.accounts, byState: byLabel(old.accounts.byState) },
    promos: {
      ...old.promos,
      avgDiscountPercentage: Math.round(old.promos.avgDiscountPercentage * 100) / 100,
      avgDiscountFixed: Math.round(old.promos.avgDiscountFixed),
    },
    suppliers: { ...old.suppliers, suppliesByState: byLabel(old.suppliers.suppliesByState) },
  };
}

describeEachEngine('panel de control', (engine) => {
  // Una sola base sembrada para todo el bloque: las pruebas solo leen
  beforeAll(async () => {
    ({ container: c, db, clock } = await createTestContainer({ idPrefix: 'x', engine }));
    now = clock.now();
    await seed();
  });
  afterAll(() => db.close());

  describe('panel de control: mismas cifras que getDashboardDataAction', () => {
    for (const range of DASHBOARD_RANGES) {
      test(`rango ${range}`, async () => {
        const data = await c.dashboard.execute({ range });
        expect(legacyShape(data)).toEqual(await expected(range));
      });
    }

    test('con otro umbral de stock', async () => {
      for (const stockLow of [0, 3, '10']) {
        expect(legacyShape(await c.dashboard.execute({ range: 'week', stockLow }))).toEqual(
          await expected('week', Number(stockLow)),
        );
      }
    });
  });

  describe('panel de control: los datos de prueba ejercitan cada cifra', () => {
    test('hoy: solo lo vendido desde la medianoche de Colombia, por hora local', async () => {
      const { sales, kpis } = await c.dashboard.execute({ range: 'today' });

      expect(sales.totalCount).toBe(1);
      expect(sales.trend).toHaveLength(11);
      expect(sales.trend.find((point) => point.count > 0)).toEqual({ bucket: '08:00', revenueMinor: 8_000_000, count: 1 });
      // Dos blusas con la mejor promoción vigente (20 %). Ayer hasta las 10 a.m.:
      // la de las 23:00 cae después y no entra
      expect(kpis.revenueMinor).toEqual({ current: 8_000_000, previous: 3_000_000 * 3 });
    });

    test('las cifras que no dependen del rango no son triviales', async () => {
      const data = await c.dashboard.execute({});

      expect(data.params).toEqual({ range: 'month', currency: 'COP', stockLowThreshold: 5 });
      expect(data.kpis.pendingBalanceMinor).toBeGreaterThan(0);
      expect(data.kpis.pendingBalanceMinor).toBe(data.accounts.totalDebtMinor);
      expect(data.customers).toMatchObject({ total: 6, withOpenAccount: 2, withEvents: 2 });
      expect(data.customers.upcomingBirthdays.map(({ fullName, age }) => [fullName, age])).toEqual([
        ['Beto Prueba', 16],
        ['Eva Prueba', 25],
        ['Ana Prueba', 35],
      ]);
      expect(data.products).toMatchObject({ total: 6, outOfStockCount: 1 });
      expect(data.products.byCategory).toContainEqual({ label: 'Sin categoría', count: 2 });
      expect(data.promos).toMatchObject({ active: 3, expired: 1, upcoming: 1, productsCovered: 3 });
      expect(data.events).toMatchObject({ active: 2, upcoming: 1, customersInvited: 2, productsLinked: 2 });
      expect(data.suppliers.topByOrders[0]).toMatchObject({ name: 'Telas', ordersCount: 3 });
    });

    test('parámetros inválidos', async () => {
      expect(await asyncFieldErrorsOf(() => c.dashboard.execute({ range: 'decade' }))).toEqual({ range: ['Rango no válido.'] });
      expect(await asyncFieldErrorsOf(() => c.dashboard.execute({ stockLow: '-1' }))).toEqual({
        stockLow: ['El umbral de stock debe ser un entero mayor o igual a 0.'],
      });
      expect(await asyncFieldErrorsOf(() => c.dashboard.execute({ currency: 'USD' }))).toEqual({
        currency: ['Por ahora solo se admite la moneda COP.'],
      });
    });
  });
});
