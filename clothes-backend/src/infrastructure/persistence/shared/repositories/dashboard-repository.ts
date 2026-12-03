import type { AccountState, ProductState, SupplyState } from '@/domain/catalog/states';
import type { DashboardFigures, DashboardQuery, UpcomingItem } from '@/domain/dashboard/dashboard';
import type { DashboardRepository } from '@/domain/dashboard/dashboard-repository';
import type { AccountRecord } from '@/domain/ledger/ledger-repository';
import type { CurrencyCode } from '@/domain/shared/money';
import type { DashboardDaoPort, SalesParams, UpcomingRow, ValidityTable } from '../dao-ports/dashboard';
import type { StatementRunner } from '../statement-runner';
import { toAccountRecord } from './sale-repositories';

const LIMITS = { topProducts: 5, birthdays: 10, lowStock: 8, upcoming: 5, suppliers: 5 };

function salesParams({ currency, window, unit }: DashboardQuery): SalesParams {
  return {
    currency,
    unit,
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

/**
 * Panel de control: cada cifra sale de una consulta agregada del DAO. Las
 * consultas van una tras otra: dentro de una transacción de la Data API no
 * pueden ir en paralelo, y en SQLite todas corren con el mismo turno.
 */
export class DaoDashboardRepository implements DashboardRepository {
  constructor(
    private readonly dao: DashboardDaoPort,
    private readonly db: StatementRunner,
  ) {}

  figures(query: DashboardQuery): Promise<DashboardFigures> {
    return this.db.run(async () => ({
      sales: await this.sales(query),
      customers: await this.customers(query),
      products: await this.products(query),
      accounts: await this.accounts(query),
      promos: await this.promos(query.window.today),
      events: await this.events(query.window.today),
      suppliers: await this.suppliers(query.stockLowThreshold),
    }));
  }

  openAccounts(currency: CurrencyCode): Promise<AccountRecord[]> {
    return this.db.run(async () => (await this.dao.openAccounts(currency)).map(toAccountRecord));
  }

  private async sales(query: DashboardQuery): Promise<DashboardFigures['sales']> {
    const params = salesParams(query);
    const totals = await this.dao.salesTotals(params);
    return {
      revenueMinor: totals.revenue,
      previousRevenueMinor: totals.previous_revenue,
      count: totals.count,
      todayRevenueMinor: totals.today_revenue,
      weekRevenueMinor: totals.week_revenue,
      monthRevenueMinor: totals.month_revenue,
      trend: (await this.dao.trend(params)).map(toRevenue),
      topProducts: (await this.dao.topProducts(params, LIMITS.topProducts)).map(toRevenue),
      byMethod: (await this.dao.salesByMethod(params)).map(toRevenue),
      byState: await this.dao.salesByState(params),
    };
  }

  private async customers({ window }: DashboardQuery): Promise<DashboardFigures['customers']> {
    const totals = await this.dao.customerTotals(window.start.toISOString(), window.end.toISOString());
    return {
      total: totals.total,
      newInRange: totals.new_in_range,
      withOpenAccount: totals.with_open_account,
      withEvents: totals.with_events,
      ages: await this.dao.ages(window.today),
      birthdays: (await this.dao.birthdays(window.today, LIMITS.birthdays)).map((row) => ({
        id: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        birthdate: row.birthdate,
        age: row.age,
      })),
    };
  }

  private async products({ currency, stockLowThreshold }: DashboardQuery): Promise<DashboardFigures['products']> {
    const totals = await this.dao.productTotals(currency);
    return {
      total: totals.total,
      stockUnits: totals.stock_units,
      inventoryValueMinor: totals.inventory_value,
      outOfStockCount: totals.out_of_stock,
      byCategory: await this.dao.productsByCategory(),
      byState: await this.dao.byState<ProductState>('products'),
      lowStock: await this.dao.lowStock(stockLowThreshold, LIMITS.lowStock),
    };
  }

  private async accounts({ currency, window }: DashboardQuery): Promise<DashboardFigures['accounts']> {
    const totals = await this.dao.accountTotals(currency, window.start.toISOString(), window.end.toISOString());
    return {
      byState: await this.dao.byState<AccountState>('accounts'),
      paymentsMinor: totals.payments,
      paymentsCount: totals.payments_count,
      productsInAccount: totals.products_in_account,
      productsSold: totals.products_sold,
    };
  }

  private async validity(table: ValidityTable, today: string) {
    return {
      ...(await this.dao.validity(table, today)),
      upcomingList: (await this.dao.upcoming(table, today, LIMITS.upcoming)).map(toUpcoming),
    };
  }

  private async promos(today: string): Promise<DashboardFigures['promos']> {
    const extras = await this.dao.promoExtras(today);
    return {
      ...(await this.validity('promos', today)),
      productsCovered: extras.products_covered,
      avgPercentage: extras.avg_percentage,
      avgFixedMinor: extras.avg_fixed,
    };
  }

  private async events(today: string): Promise<DashboardFigures['events']> {
    const links = await this.dao.eventLinks();
    return { ...(await this.validity('events', today)), customersInvited: links.customers, productsLinked: links.products };
  }

  private async suppliers(threshold: number): Promise<DashboardFigures['suppliers']> {
    const totals = await this.dao.supplyTotals(threshold);
    return {
      total: totals.total_suppliers,
      topByOrders: (await this.dao.topSuppliers(LIMITS.suppliers)).map((row) => ({
        id: row.id,
        name: row.name,
        ordersCount: row.orders_count,
      })),
      suppliesByState: await this.dao.byState<SupplyState>('supplies'),
      lowStockSupplies: totals.low_stock,
      totalSupplies: totals.total_supplies,
    };
  }
}
