import type { PaymentMethod, SaleState } from '@/domain/catalog/states';
import type { BucketUnit } from '@/domain/dashboard/dashboard';
import { BUSINESS_UTC_OFFSET_MINUTES } from '@/domain/shared/dates';
import type { CurrencyCode } from '@/domain/shared/money';
import type {
  AccountTotalsRow,
  AgeRow,
  BirthdayRow,
  CategoryCountRow,
  CodeCountRow,
  CodeRevenueRow,
  CustomerTotalsRow,
  DashboardDaoPort,
  EventLinksRow,
  LowStockRow,
  ProductTotalsRow,
  PromoExtrasRow,
  SalesParams,
  SalesTotalsRow,
  StateTable,
  SupplyTotalsRow,
  TopProductRow,
  TopSupplierRow,
  TrendRow,
  UpcomingRow,
  ValidityRow,
  ValidityTable,
} from '../../shared/dao-ports/dashboard';
import type { AccountRow } from '../../shared/dao-ports/sale';
import { SALE_TOTAL_SQL } from '../../shared/views';
import type { PostgresDatabase } from '../postgres-database';
import { ordered } from './view';

/** Patrón de `to_char` de cada cubeta: el mismo texto que el `strftime` de SQLite */
const PATTERNS: Record<BucketUnit, string> = { hour: 'HH24:00', day: 'YYYY-MM-DD', month: 'YYYY-MM' };

/**
 * `SUM` de enteros es `numeric` en Postgres: se pasa a `BIGINT` para que
 * llegue como número (en SQLite ya lo es).
 */
const sum = (expression: string) => `CAST(COALESCE(SUM(${expression}), 0) AS BIGINT)`;

/** Promedio como lo calcula SQLite: la suma entera entre el conteo, en doble precisión */
const average = (expression: string) =>
  `CAST(SUM(${expression}) AS DOUBLE PRECISION) / NULLIF(COUNT(${expression}), 0)`;

// Total de la venta: productos a su precio fijado más el ajuste (igual que la vista de ventas)
const SALE_TOTALS = `
  WITH sale_totals AS (
    SELECT s.id, s.method, s.state, s.created_at, ${SALE_TOTAL_SQL} AS total
      FROM sales s
     WHERE s.currency = :currency
  )`;

const IN_WINDOW = 'created_at BETWEEN :start AND :end';

/** Vigencia de promociones y eventos contra `:today` (extremos incluidos, `NULL` abierto) */
const ACTIVE = '(valid_from IS NULL OR valid_from <= :today) AND (valid_to IS NULL OR valid_to >= :today)';
const EXPIRED = 'valid_to IS NOT NULL AND valid_to < :today';
const UPCOMING = 'valid_from IS NOT NULL AND valid_from > :today';

// Años cumplidos a `:today`: resta uno si el cumpleaños de este año no ha llegado
const AGE = `CAST(substr(:today, 1, 4) AS INTEGER) - CAST(substr(birthdate, 1, 4) AS INTEGER)
             - CASE WHEN substr(:today, 6, 5) < substr(birthdate, 6, 5) THEN 1 ELSE 0 END`;

const LIMIT = 'LIMIT CAST(:limit AS INTEGER)';

/**
 * Agregaciones del panel de control. Solo SQL, solo lectura. Mismas filas,
 * orden y desempates que el `DashboardDao` de SQLite: los `NULL` se ordenan
 * primero (como en SQLite) y las fechas se agrupan en la hora del negocio.
 */
export class DashboardDao implements DashboardDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  async salesTotals(params: SalesParams): Promise<SalesTotalsRow> {
    const row = await this.db.get<SalesTotalsRow>(
      `${SALE_TOTALS}
       SELECT ${sum(`CASE WHEN ${IN_WINDOW} THEN total END`)} AS revenue,
              ${sum(`CASE WHEN ${IN_WINDOW} THEN NULL WHEN created_at BETWEEN :prevStart AND :prevEnd THEN total END`)}
                AS previous_revenue,
              COUNT(CASE WHEN ${IN_WINDOW} THEN 1 END) AS count,
              ${sum('CASE WHEN created_at >= :todayStart THEN total END')} AS today_revenue,
              ${sum('CASE WHEN created_at >= :weekAgo THEN total END')} AS week_revenue,
              ${sum('CASE WHEN created_at >= :monthAgo THEN total END')} AS month_revenue
         FROM sale_totals`,
      params,
    );
    return row!;
  }

  /** `created_at` es texto ISO en UTC: se lee como instante, se pasa a UTC y se corre al desfase del negocio */
  trend(params: SalesParams): Promise<TrendRow[]> {
    return this.db.all<TrendRow>(
      `${SALE_TOTALS}
       SELECT to_char((CAST(created_at AS TIMESTAMPTZ) AT TIME ZONE 'UTC')
                      + make_interval(mins => CAST(:offset AS INTEGER)), :pattern) AS bucket,
              ${sum('total')} AS revenue, COUNT(*) AS count
         FROM sale_totals
        WHERE ${IN_WINDOW}
        GROUP BY bucket`,
      { ...params, pattern: PATTERNS[params.unit], offset: BUSINESS_UTC_OFFSET_MINUTES },
    );
  }

  topProducts(params: SalesParams, limit: number): Promise<TopProductRow[]> {
    return this.db.all<TopProductRow>(
      `SELECT p.id, p.name, c.label AS category,
              ${sum('d.quantity')} AS quantity, ${sum('d.unit_price_minor * d.quantity')} AS revenue
         FROM product_details d
         JOIN sales s ON s.id = d.sale_id
         JOIN products p ON p.id = d.product_id
         LEFT JOIN product_categories c ON c.code = p.category_code
        WHERE s.currency = :currency AND s.created_at BETWEEN :start AND :end
        GROUP BY p.id, c.label
        ORDER BY quantity DESC, revenue DESC, p.name, p.id
        ${LIMIT}`,
      { ...params, limit },
    );
  }

  salesByMethod(params: SalesParams): Promise<CodeRevenueRow<PaymentMethod | null>[]> {
    return this.db.all<CodeRevenueRow<PaymentMethod | null>>(
      `${SALE_TOTALS}
       SELECT method AS code, ${sum('total')} AS revenue FROM sale_totals
        WHERE ${IN_WINDOW} GROUP BY method ORDER BY revenue DESC, ${ordered('code')}`,
      params,
    );
  }

  salesByState(params: SalesParams): Promise<CodeCountRow<SaleState>[]> {
    return this.db.all<CodeCountRow<SaleState>>(
      `${SALE_TOTALS}
       SELECT state AS code, COUNT(*) AS count FROM sale_totals
        WHERE ${IN_WINDOW} GROUP BY state ORDER BY count DESC, code`,
      params,
    );
  }

  async customerTotals(start: string, end: string): Promise<CustomerTotalsRow> {
    const row = await this.db.get<CustomerTotalsRow>(
      `SELECT COUNT(*) AS total,
              COUNT(CASE WHEN ${IN_WINDOW} THEN 1 END) AS new_in_range,
              (SELECT COUNT(*) FROM accounts WHERE state <> 'FREE') AS with_open_account,
              (SELECT COUNT(DISTINCT customer_id) FROM event_customers) AS with_events
         FROM customers`,
      { start, end },
    );
    return row!;
  }

  ages(today: string): Promise<AgeRow[]> {
    return this.db.all<AgeRow>(
      `SELECT age, COUNT(*) AS count
         FROM (SELECT ${AGE} AS age FROM customers WHERE birthdate IS NOT NULL) AS ages
        WHERE age >= 0
        GROUP BY age`,
      { today },
    );
  }

  birthdays(today: string, limit: number): Promise<BirthdayRow[]> {
    return this.db.all<BirthdayRow>(
      `SELECT id, first_name, last_name, birthdate, ${AGE} AS age
         FROM customers
        WHERE substr(birthdate, 6, 2) = substr(:today, 6, 2)
        ORDER BY substr(birthdate, 9, 2), first_name, last_name, id
        ${LIMIT}`,
      { today, limit },
    );
  }

  async productTotals(currency: CurrencyCode): Promise<ProductTotalsRow> {
    const row = await this.db.get<ProductTotalsRow>(
      `SELECT COUNT(*) AS total,
              ${sum('stock')} AS stock_units,
              ${sum('CASE WHEN currency = :currency THEN price_minor * stock END')} AS inventory_value,
              COUNT(CASE WHEN stock = 0 THEN 1 END) AS out_of_stock
         FROM products`,
      { currency },
    );
    return row!;
  }

  productsByCategory(): Promise<CategoryCountRow[]> {
    return this.db.all<CategoryCountRow>(
      `SELECT c.label, COUNT(*) AS count
         FROM products p LEFT JOIN product_categories c ON c.code = p.category_code
        GROUP BY p.category_code, c.label
        ORDER BY count DESC, c.label NULLS FIRST`,
    );
  }

  byState<C extends string>(table: StateTable): Promise<CodeCountRow<C>[]> {
    return this.db.all<CodeCountRow<C>>(
      `SELECT state AS code, COUNT(*) AS count FROM ${table} GROUP BY state ORDER BY count DESC, code`,
    );
  }

  lowStock(threshold: number, limit: number): Promise<LowStockRow[]> {
    return this.db.all<LowStockRow>(
      `SELECT p.id, p.name, p.stock, c.label AS category
         FROM products p LEFT JOIN product_categories c ON c.code = p.category_code
        WHERE p.stock <= CAST(:threshold AS NUMERIC)
        ORDER BY p.stock, p.name, p.id
        ${LIMIT}`,
      { threshold, limit },
    );
  }

  async accountTotals(currency: CurrencyCode, start: string, end: string): Promise<AccountTotalsRow> {
    const row = await this.db.get<AccountTotalsRow>(
      `SELECT (SELECT ${sum('amount_minor')} FROM account_payments
                WHERE currency = :currency AND ${IN_WINDOW}) AS payments,
              (SELECT COUNT(*) FROM account_payments WHERE currency = :currency AND ${IN_WINDOW}) AS payments_count,
              (SELECT COUNT(*) FROM product_details WHERE account_id IS NOT NULL) AS products_in_account,
              (SELECT COUNT(*) FROM product_details WHERE account_id IS NULL AND sale_id IS NOT NULL) AS products_sold`,
      { currency, start, end },
    );
    return row!;
  }

  async validity(table: ValidityTable, today: string): Promise<ValidityRow> {
    const row = await this.db.get<ValidityRow>(
      `SELECT COUNT(CASE WHEN ${ACTIVE} THEN 1 END) AS active,
              COUNT(CASE WHEN ${EXPIRED} THEN 1 END) AS expired,
              COUNT(CASE WHEN ${UPCOMING} THEN 1 END) AS upcoming
         FROM ${table}`,
      { today },
    );
    return row!;
  }

  upcoming(table: ValidityTable, today: string, limit: number): Promise<UpcomingRow[]> {
    return this.db.all<UpcomingRow>(
      `SELECT id, name, valid_from, valid_to FROM ${table}
        WHERE NOT (${EXPIRED})
        ORDER BY COALESCE(valid_from, :today), name, id
        ${LIMIT}`,
      { today, limit },
    );
  }

  async promoExtras(today: string): Promise<PromoExtrasRow> {
    const row = await this.db.get<PromoExtrasRow>(
      `SELECT (SELECT COUNT(DISTINCT pp.product_id) FROM product_promos pp
                 JOIN promos ON promos.id = pp.promo_id WHERE ${ACTIVE}) AS products_covered,
              ${average("CASE WHEN discount_type = 'percentage' THEN discount_value END")} AS avg_percentage,
              ${average("CASE WHEN discount_type = 'fixed' THEN discount_value END")} AS avg_fixed
         FROM promos
        WHERE ${ACTIVE}`,
      { today },
    );
    return row!;
  }

  async eventLinks(): Promise<EventLinksRow> {
    const row = await this.db.get<EventLinksRow>(
      `SELECT (SELECT COUNT(DISTINCT customer_id) FROM event_customers) AS customers,
              (SELECT COUNT(DISTINCT product_id) FROM event_products) AS products`,
    );
    return row!;
  }

  topSuppliers(limit: number): Promise<TopSupplierRow[]> {
    return this.db.all<TopSupplierRow>(
      `SELECT s.id, s.name,
              (SELECT COUNT(*) FROM orders o JOIN supplies su ON su.id = o.supply_id
                WHERE su.supplier_id = s.id) AS orders_count
         FROM suppliers s
        ORDER BY orders_count DESC, s.name, s.id
        ${LIMIT}`,
      { limit },
    );
  }

  async supplyTotals(threshold: number): Promise<SupplyTotalsRow> {
    const row = await this.db.get<SupplyTotalsRow>(
      `SELECT (SELECT COUNT(*) FROM suppliers) AS total_suppliers,
              COUNT(*) AS total_supplies,
              COUNT(CASE WHEN stock <= CAST(:threshold AS NUMERIC) THEN 1 END) AS low_stock
         FROM supplies`,
      { threshold },
    );
    return row!;
  }

  openAccounts(currency: CurrencyCode): Promise<AccountRow[]> {
    return this.db.all<AccountRow>(
      `SELECT id, customer_id, state, currency FROM accounts
        WHERE state <> 'FREE' AND currency = :currency ORDER BY id`,
      { currency },
    );
  }
}
