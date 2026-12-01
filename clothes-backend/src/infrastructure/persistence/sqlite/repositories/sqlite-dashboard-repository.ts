import type { AccountState, ProductState, SupplyState } from '@/domain/catalog/states';
import type { BucketUnit, DashboardFigures, DashboardQuery, UpcomingItem } from '@/domain/dashboard/dashboard';
import type { DashboardRepository } from '@/domain/dashboard/dashboard-repository';
import { BUSINESS_UTC_OFFSET_MINUTES } from '@/domain/shared/dates';
import type { AccountRecord } from '@/domain/ledger/ledger-repository';
import type { CurrencyCode } from '@/domain/shared/money';
import type { DashboardDao, SalesParams, UpcomingRow } from '../dao/dashboard-dao';

const PATTERNS: Record<BucketUnit, string> = { hour: '%H:00', day: '%Y-%m-%d', month: '%Y-%m' };

const LIMITS = { topProducts: 5, birthdays: 10, lowStock: 8, upcoming: 5, suppliers: 5 };

function salesParams({ currency, window, unit }: DashboardQuery): SalesParams {
  return {
    currency,
    pattern: PATTERNS[unit],
    offset: `${BUSINESS_UTC_OFFSET_MINUTES} minutes`,
    start: window.start.toISOString(),
    end: window.end.toISOString(),
    prevStart: window.prevStart.toISOString(),
    prevEnd: window.prevEnd.toISOString(),
    todayStart: window.todayStart.toISOString(),
    weekAgo: window.weekAgo.toISOString(),
    monthAgo: window.monthAgo.toISOString(),
  };
}

const toUpcoming = (row: UpcomingRow): UpcomingItem => ({
  id: row.id,
  name: row.name,
  validFrom: row.valid_from,
  validTo: row.valid_to,
});

const toRevenue = <R extends { revenue: number }>({ revenue, ...rest }: R) => ({ ...rest, revenueMinor: revenue });

/** Panel de control sobre SQLite: cada cifra sale de una consulta agregada */
export class SqliteDashboardRepository implements DashboardRepository {
  constructor(private readonly dao: DashboardDao) {}

  figures(query: DashboardQuery): DashboardFigures {
    return {
      sales: this.sales(query),
      customers: this.customers(query),
      products: this.products(query),
      accounts: this.accounts(query),
      promos: this.promos(query.window.today),
      events: this.events(query.window.today),
      suppliers: this.suppliers(query.stockLowThreshold),
    };
  }

  openAccounts(currency: CurrencyCode): AccountRecord[] {
    return this.dao.openAccounts(currency).map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      state: row.state,
      currency: row.currency,
    }));
  }

  private sales(query: DashboardQuery): DashboardFigures['sales'] {
    const params = salesParams(query);
    const totals = this.dao.salesTotals(params);
    return {
      revenueMinor: totals.revenue,
      previousRevenueMinor: totals.previous_revenue,
      count: totals.count,
      todayRevenueMinor: totals.today_revenue,
      weekRevenueMinor: totals.week_revenue,
      monthRevenueMinor: totals.month_revenue,
      trend: this.dao.trend(params).map(toRevenue),
      topProducts: this.dao.topProducts(params, LIMITS.topProducts).map(toRevenue),
      byMethod: this.dao.salesByMethod(params).map(toRevenue),
      byState: this.dao.salesByState(params),
    };
  }

  private customers({ window }: DashboardQuery): DashboardFigures['customers'] {
    const totals = this.dao.customerTotals(window.start.toISOString(), window.end.toISOString());
    return {
      total: totals.total,
      newInRange: totals.new_in_range,
      withOpenAccount: totals.with_open_account,
      withEvents: totals.with_events,
      ages: this.dao.ages(window.today),
      birthdays: this.dao.birthdays(window.today, LIMITS.birthdays).map((row) => ({
        id: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        birthdate: row.birthdate,
        age: row.age,
      })),
    };
  }

  private products({ currency, stockLowThreshold }: DashboardQuery): DashboardFigures['products'] {
    const totals = this.dao.productTotals(currency);
    return {
      total: totals.total,
      stockUnits: totals.stock_units,
      inventoryValueMinor: totals.inventory_value,
      outOfStockCount: totals.out_of_stock,
      byCategory: this.dao.productsByCategory(),
      byState: this.dao.byState<ProductState>('products'),
      lowStock: this.dao.lowStock(stockLowThreshold, LIMITS.lowStock),
    };
  }

  private accounts({ currency, window }: DashboardQuery): DashboardFigures['accounts'] {
    const totals = this.dao.accountTotals(currency, window.start.toISOString(), window.end.toISOString());
    return {
      byState: this.dao.byState<AccountState>('accounts'),
      paymentsMinor: totals.payments,
      paymentsCount: totals.payments_count,
      productsInAccount: totals.products_in_account,
      productsSold: totals.products_sold,
    };
  }

  private validity(table: 'promos' | 'events', today: string) {
    return {
      ...this.dao.validity(table, today),
      upcomingList: this.dao.upcoming(table, today, LIMITS.upcoming).map(toUpcoming),
    };
  }

  private promos(today: string): DashboardFigures['promos'] {
    const extras = this.dao.promoExtras(today);
    return {
      ...this.validity('promos', today),
      productsCovered: extras.products_covered,
      avgPercentage: extras.avg_percentage,
      avgFixedMinor: extras.avg_fixed,
    };
  }

  private events(today: string): DashboardFigures['events'] {
    const links = this.dao.eventLinks();
    return { ...this.validity('events', today), customersInvited: links.customers, productsLinked: links.products };
  }

  private suppliers(threshold: number): DashboardFigures['suppliers'] {
    const totals = this.dao.supplyTotals(threshold);
    return {
      total: totals.total_suppliers,
      topByOrders: this.dao.topSuppliers(LIMITS.suppliers).map((row) => ({
        id: row.id,
        name: row.name,
        ordersCount: row.orders_count,
      })),
      suppliesByState: this.dao.byState<SupplyState>('supplies'),
      lowStockSupplies: totals.low_stock,
      totalSupplies: totals.total_supplies,
    };
  }
}
