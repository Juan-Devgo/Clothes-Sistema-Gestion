import { describe, expect, test } from 'bun:test';
import {
  bucketUnit,
  buildDashboard,
  dashboardWindow,
  parseDashboardParams,
  trendBuckets,
  type DashboardFigures,
} from '@/domain/dashboard/dashboard';
import { fieldErrorsOf } from '../support/errors';

// 10 a.m. en Colombia
const NOW = new Date('2026-07-01T15:00:00.000Z');

const iso = (window: ReturnType<typeof dashboardWindow>) => ({
  start: window.start.toISOString(),
  prevStart: window.prevStart.toISOString(),
  prevEnd: window.prevEnd.toISOString(),
});

describe('parámetros del panel', () => {
  test('por defecto: último mes, COP y umbral 5', () => {
    expect(parseDashboardParams({})).toEqual({ range: 'month', currency: 'COP', stockLowThreshold: 5 });
    expect(parseDashboardParams({ range: 'year', stockLow: '' })).toMatchObject({ range: 'year', stockLowThreshold: 5 });
    expect(parseDashboardParams({ stockLow: '0' }).stockLowThreshold).toBe(0);
    expect(parseDashboardParams({ stockLow: 12 }).stockLowThreshold).toBe(12);
  });

  test('rechaza rango, umbral y moneda no válidos', () => {
    const threshold = ['El umbral de stock debe ser un entero mayor o igual a 0.'];
    expect(fieldErrorsOf(() => parseDashboardParams({ range: 'hoy' }))).toEqual({ range: ['Rango no válido.'] });
    for (const stockLow of ['abc', '1.5', '-2', -1]) {
      expect(fieldErrorsOf(() => parseDashboardParams({ stockLow }))).toEqual({ stockLow: threshold });
    }
    expect(fieldErrorsOf(() => parseDashboardParams({ stockLow: true as never }))).toEqual({ stockLow: threshold });
    expect(fieldErrorsOf(() => parseDashboardParams({ currency: 'EUR' }))).toEqual({
      currency: ['Por ahora solo se admite la moneda COP.'],
    });
  });
});

describe('ventana de fechas (hora de Colombia)', () => {
  test('hoy: desde la medianoche local; el anterior es ayer hasta esta misma hora', () => {
    const window = dashboardWindow('today', NOW);
    expect(iso(window)).toEqual({
      start: '2026-07-01T05:00:00.000Z',
      prevStart: '2026-06-30T05:00:00.000Z',
      prevEnd: '2026-06-30T15:00:00.000Z',
    });
    expect(window.today).toBe('2026-07-01');
    expect(window.todayStart).toEqual(window.start);
    expect(window.weekAgo.toISOString()).toBe('2026-06-24T15:00:00.000Z');
    expect(window.monthAgo.toISOString()).toBe('2026-06-01T15:00:00.000Z');
  });

  test('semana, mes, semestre y año: el anterior es la misma ventana corrida', () => {
    expect(iso(dashboardWindow('week', NOW))).toEqual({
      start: '2026-06-24T15:00:00.000Z',
      prevStart: '2026-06-17T15:00:00.000Z',
      prevEnd: '2026-06-24T15:00:00.000Z',
    });
    expect(iso(dashboardWindow('month', NOW)).start).toBe('2026-06-01T15:00:00.000Z');
    expect(iso(dashboardWindow('semester', NOW))).toEqual({
      start: '2026-01-01T15:00:00.000Z',
      prevStart: '2025-07-04T15:00:00.000Z',
      prevEnd: '2026-01-01T15:00:00.000Z',
    });
    expect(iso(dashboardWindow('year', NOW)).start).toBe('2025-07-01T15:00:00.000Z');
  });

  test('a las 11 p.m. en Colombia ya es otro día en UTC, pero no en el negocio', () => {
    const late = new Date('2026-07-02T04:00:00.000Z');
    expect(dashboardWindow('today', late).today).toBe('2026-07-01');
    expect(dashboardWindow('today', late).start.toISOString()).toBe('2026-07-01T05:00:00.000Z');
  });
});

describe('cubetas de la tendencia', () => {
  const buckets = (range: Parameters<typeof bucketUnit>[0]) =>
    trendBuckets(dashboardWindow(range, NOW), bucketUnit(range));

  test('hoy por hora, semana y mes por día, semestre y año por mes', () => {
    expect(buckets('today')).toEqual(Array.from({ length: 11 }, (_, h) => `${String(h).padStart(2, '0')}:00`));
    expect(buckets('week')).toEqual([
      '2026-06-24',
      '2026-06-25',
      '2026-06-26',
      '2026-06-27',
      '2026-06-28',
      '2026-06-29',
      '2026-06-30',
      '2026-07-01',
    ]);
    expect(buckets('month')).toHaveLength(31);
    expect(buckets('semester')).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07']);
    expect(buckets('year')).toHaveLength(13);
    expect(buckets('year')[0]).toBe('2025-07');
  });
});

describe('armar la respuesta', () => {
  const empty: DashboardFigures = {
    sales: {
      revenueMinor: 0,
      previousRevenueMinor: 0,
      count: 0,
      todayRevenueMinor: 0,
      weekRevenueMinor: 0,
      monthRevenueMinor: 0,
      trend: [],
      topProducts: [],
      byMethod: [],
      byState: [],
    },
    customers: { total: 0, newInRange: 0, withOpenAccount: 0, withEvents: 0, ages: [], birthdays: [] },
    products: { total: 0, stockUnits: 0, inventoryValueMinor: 0, outOfStockCount: 0, byCategory: [], byState: [], lowStock: [] },
    accounts: { byState: [], paymentsMinor: 0, paymentsCount: 0, productsInAccount: 0, productsSold: 0 },
    promos: { active: 0, expired: 0, upcoming: 0, upcomingList: [], productsCovered: 0, avgPercentage: null, avgFixedMinor: null },
    events: { active: 0, expired: 0, upcoming: 0, upcomingList: [], customersInvited: 0, productsLinked: 0 },
    suppliers: { total: 0, topByOrders: [], suppliesByState: [], lowStockSupplies: 0, totalSupplies: 0 },
  };
  const params = parseDashboardParams({ range: 'week' });
  const window = dashboardWindow('week', NOW);

  test('sin datos: cubetas en cero, promedios en cero y todas las edades', () => {
    const data = buildDashboard(params, window, empty, 0);
    expect(data.availableCurrencies).toEqual(['COP']);
    expect(data.sales.trend).toHaveLength(8);
    expect(data.sales.trend.every((point) => point.revenueMinor === 0 && point.count === 0)).toBe(true);
    expect(data.sales.avgTicketMinor).toBe(0);
    expect(data.promos).toMatchObject({ avgDiscountPercentage: 0, avgDiscountFixedMinor: 0 });
    expect(data.customers.ageDistribution).toEqual([
      { label: '<18', count: 0 },
      { label: '18-25', count: 0 },
      { label: '26-35', count: 0 },
      { label: '36-50', count: 0 },
      { label: '51+', count: 0 },
    ]);
  });

  test('pone etiquetas, agrupa edades, redondea promedios y completa la tendencia', () => {
    const data = buildDashboard(
      params,
      window,
      {
        ...empty,
        sales: {
          ...empty.sales,
          revenueMinor: 1_000,
          count: 3,
          trend: [{ bucket: '2026-06-30', revenueMinor: 1_000, count: 3 }, { bucket: '1999-01-01', revenueMinor: 5, count: 1 }],
          byMethod: [{ code: 'NEQUI', revenueMinor: 1_000 }, { code: null, revenueMinor: 300 }],
          byState: [{ code: 'CREDIT', count: 3 }],
        },
        customers: {
          ...empty.customers,
          ages: [
            { age: 17, count: 1 },
            { age: 18, count: 2 },
            { age: 51, count: 1 },
            { age: 90, count: 1 },
          ],
          birthdays: [{ id: 'c1', firstName: 'Ana', lastName: '', birthdate: '2030-07-09', age: -4 }],
        },
        products: { ...empty.products, byCategory: [{ label: null, count: 2 }], byState: [{ code: 'NO_STOCK', count: 2 }] },
        accounts: { ...empty.accounts, byState: [{ code: 'FREE', count: 4 }] },
        promos: { ...empty.promos, avgPercentage: 100 / 3, avgFixedMinor: 1_000_000 / 3 },
        suppliers: { ...empty.suppliers, suppliesByState: [{ code: 'RETIRED', count: 1 }] },
      },
      7_500,
    );

    expect(data.kpis.pendingBalanceMinor).toBe(7_500);
    expect(data.accounts.totalDebtMinor).toBe(7_500);
    expect(data.sales.avgTicketMinor).toBe(333);
    expect(data.sales.trend.find((point) => point.bucket === '2026-06-30')).toEqual({
      bucket: '2026-06-30',
      revenueMinor: 1_000,
      count: 3,
    });
    expect(data.sales.trend.some((point) => point.bucket === '1999-01-01')).toBe(false);
    expect(data.sales.byMethod).toEqual([
      { code: 'NEQUI', label: 'Nequi', revenueMinor: 1_000 },
      { code: null, label: 'Sin método', revenueMinor: 300 },
    ]);
    expect(data.sales.byState).toEqual([{ code: 'CREDIT', label: 'Crédito', count: 3 }]);
    expect(data.customers.ageDistribution.map(({ count }) => count)).toEqual([1, 2, 0, 0, 2]);
    expect(data.customers.upcomingBirthdays).toEqual([{ id: 'c1', fullName: 'Ana', birthdate: '2030-07-09', age: 0 }]);
    expect(data.products.byCategory).toEqual([{ label: 'Sin categoría', count: 2 }]);
    expect(data.products.byState).toEqual([{ code: 'NO_STOCK', label: 'Sin Stock', count: 2 }]);
    expect(data.accounts.byState).toEqual([{ code: 'FREE', label: 'Libre', count: 4 }]);
    expect(data.promos).toMatchObject({ avgDiscountPercentage: 33.33, avgDiscountFixedMinor: 333_333 });
    expect(data.suppliers.suppliesByState).toEqual([{ code: 'RETIRED', label: 'Retirado', count: 1 }]);
  });
});
