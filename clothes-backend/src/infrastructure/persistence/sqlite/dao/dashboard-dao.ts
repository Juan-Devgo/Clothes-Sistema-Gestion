import type { Database } from 'bun:sqlite';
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

/** Patrón de `strftime` de cada cubeta */
const PATTERNS: Record<BucketUnit, string> = { hour: '%H:00', day: '%Y-%m-%d', month: '%Y-%m' };

/** Modificador de `strftime` que pasa a la hora del negocio, p. ej. `-300 minutes` */
const OFFSET = `${BUSINESS_UTC_OFFSET_MINUTES} minutes`;

// `type` y no `interface`: bun:sqlite exige una firma de índice
type SalesBindings = SalesParams & { pattern: string; offset: string };

function salesBindings(params: SalesParams): SalesBindings {
  return { ...params, pattern: PATTERNS[params.unit], offset: OFFSET };
}

// Total de la venta: productos a su precio fijado más el ajuste (igual que la vista de ventas)
const SALE_TOTALS = `
  WITH sale_totals AS (
    SELECT s.id, s.method, s.state, s.created_at, ${SALE_TOTAL_SQL} AS total
      FROM sales s
     WHERE s.currency = $currency
  )`;

const IN_WINDOW = 'created_at BETWEEN $start AND $end';

/** Vigencia de promociones y eventos contra `$today` (extremos incluidos, `NULL` abierto) */
const ACTIVE = '(valid_from IS NULL OR valid_from <= $today) AND (valid_to IS NULL OR valid_to >= $today)';
const EXPIRED = 'valid_to IS NOT NULL AND valid_to < $today';
const UPCOMING = 'valid_from IS NOT NULL AND valid_from > $today';

// Años cumplidos a `$today`: resta uno si el cumpleaños de este año no ha llegado
const AGE = `CAST(substr($today, 1, 4) AS INTEGER) - CAST(substr(birthdate, 1, 4) AS INTEGER)
             - (substr($today, 6, 5) < substr(birthdate, 6, 5))`;

/** Agregaciones del panel de control. Solo SQL, solo lectura. */
export class DashboardDao implements DashboardDaoPort {
  constructor(private readonly db: Database) {}

  salesTotals(params: SalesParams): SalesTotalsRow {
    return this.db
      .query<SalesTotalsRow, SalesParams>(
        `${SALE_TOTALS}
         SELECT COALESCE(SUM(CASE WHEN ${IN_WINDOW} THEN total END), 0) AS revenue,
                COALESCE(SUM(CASE WHEN ${IN_WINDOW} THEN NULL
                                  WHEN created_at BETWEEN $prevStart AND $prevEnd THEN total END), 0) AS previous_revenue,
                COUNT(CASE WHEN ${IN_WINDOW} THEN 1 END) AS count,
                COALESCE(SUM(CASE WHEN created_at >= $todayStart THEN total END), 0) AS today_revenue,
                COALESCE(SUM(CASE WHEN created_at >= $weekAgo THEN total END), 0) AS week_revenue,
                COALESCE(SUM(CASE WHEN created_at >= $monthAgo THEN total END), 0) AS month_revenue
           FROM sale_totals`,
      )
      .get(params)!;
  }

  trend(params: SalesParams): TrendRow[] {
    return this.db
      .query<TrendRow, SalesBindings>(
        `${SALE_TOTALS}
         SELECT strftime($pattern, created_at, $offset) AS bucket, SUM(total) AS revenue, COUNT(*) AS count
           FROM sale_totals
          WHERE ${IN_WINDOW}
          GROUP BY bucket`,
      )
      .all(salesBindings(params));
  }

  /** Por unidades vendidas; desempata por ingreso y nombre */
  topProducts(params: SalesParams, limit: number): TopProductRow[] {
    return this.db
      .query<TopProductRow, SalesParams & { limit: number }>(
        `SELECT p.id, p.name, c.label AS category,
                SUM(d.quantity) AS quantity, SUM(d.unit_price_minor * d.quantity) AS revenue
           FROM product_details d
           JOIN sales s ON s.id = d.sale_id
           JOIN products p ON p.id = d.product_id
           LEFT JOIN product_categories c ON c.code = p.category_code
          WHERE s.currency = $currency AND s.created_at BETWEEN $start AND $end
          GROUP BY p.id
          ORDER BY quantity DESC, revenue DESC, p.name, p.id
          LIMIT $limit`,
      )
      .all({ ...params, limit });
  }

  salesByMethod(params: SalesParams): CodeRevenueRow<PaymentMethod | null>[] {
    return this.db
      .query<CodeRevenueRow<PaymentMethod | null>, SalesParams>(
        `${SALE_TOTALS}
         SELECT method AS code, SUM(total) AS revenue FROM sale_totals
          WHERE ${IN_WINDOW} GROUP BY method ORDER BY revenue DESC, code`,
      )
      .all(params);
  }

  salesByState(params: SalesParams): CodeCountRow<SaleState>[] {
    return this.db
      .query<CodeCountRow<SaleState>, SalesParams>(
        `${SALE_TOTALS}
         SELECT state AS code, COUNT(*) AS count FROM sale_totals
          WHERE ${IN_WINDOW} GROUP BY state ORDER BY count DESC, code`,
      )
      .all(params);
  }

  customerTotals(start: string, end: string): CustomerTotalsRow {
    return this.db
      .query<CustomerTotalsRow, { start: string; end: string }>(
        `SELECT COUNT(*) AS total,
                COUNT(CASE WHEN ${IN_WINDOW} THEN 1 END) AS new_in_range,
                (SELECT COUNT(*) FROM accounts WHERE state <> 'FREE') AS with_open_account,
                (SELECT COUNT(DISTINCT customer_id) FROM event_customers) AS with_events
           FROM customers`,
      )
      .get({ start, end })!;
  }

  /** Edad cumplida a `$today` de cada cliente con fecha de nacimiento, agrupada */
  ages(today: string): AgeRow[] {
    return this.db
      .query<AgeRow, { today: string }>(
        `SELECT age, COUNT(*) AS count
           FROM (SELECT ${AGE} AS age FROM customers WHERE birthdate IS NOT NULL)
          WHERE age >= 0
          GROUP BY age`,
      )
      .all({ today });
  }

  /** Los que cumplen años en el mes de `$today`, por día */
  birthdays(today: string, limit: number): BirthdayRow[] {
    return this.db
      .query<BirthdayRow, { today: string; limit: number }>(
        `SELECT id, first_name, last_name, birthdate, ${AGE} AS age
           FROM customers
          WHERE substr(birthdate, 6, 2) = substr($today, 6, 2)
          ORDER BY substr(birthdate, 9, 2), first_name, last_name, id
          LIMIT $limit`,
      )
      .all({ today, limit });
  }

  productTotals(currency: CurrencyCode): ProductTotalsRow {
    return this.db
      .query<ProductTotalsRow, { currency: CurrencyCode }>(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(stock), 0) AS stock_units,
                COALESCE(SUM(CASE WHEN currency = $currency THEN price_minor * stock END), 0) AS inventory_value,
                COUNT(CASE WHEN stock = 0 THEN 1 END) AS out_of_stock
           FROM products`,
      )
      .get({ currency })!;
  }

  productsByCategory(): CategoryCountRow[] {
    return this.db
      .query<CategoryCountRow, []>(
        `SELECT c.label, COUNT(*) AS count
           FROM products p LEFT JOIN product_categories c ON c.code = p.category_code
          GROUP BY p.category_code
          ORDER BY count DESC, c.label`,
      )
      .all();
  }

  /** Conteo por `state` de una tabla con estado */
  byState<C extends string>(table: StateTable): CodeCountRow<C>[] {
    return this.db
      .query<CodeCountRow<C>, []>(
        `SELECT state AS code, COUNT(*) AS count FROM ${table} GROUP BY state ORDER BY count DESC, code`,
      )
      .all();
  }

  lowStock(threshold: number, limit: number): LowStockRow[] {
    return this.db
      .query<LowStockRow, { threshold: number; limit: number }>(
        `SELECT p.id, p.name, p.stock, c.label AS category
           FROM products p LEFT JOIN product_categories c ON c.code = p.category_code
          WHERE p.stock <= $threshold
          ORDER BY p.stock, p.name, p.id
          LIMIT $limit`,
      )
      .all({ threshold, limit });
  }

  accountTotals(currency: CurrencyCode, start: string, end: string): AccountTotalsRow {
    return this.db
      .query<AccountTotalsRow, { currency: CurrencyCode; start: string; end: string }>(
        `SELECT (SELECT COALESCE(SUM(amount_minor), 0) FROM account_payments
                  WHERE currency = $currency AND ${IN_WINDOW}) AS payments,
                (SELECT COUNT(*) FROM account_payments WHERE currency = $currency AND ${IN_WINDOW}) AS payments_count,
                (SELECT COUNT(*) FROM product_details WHERE account_id IS NOT NULL) AS products_in_account,
                (SELECT COUNT(*) FROM product_details WHERE account_id IS NULL AND sale_id IS NOT NULL) AS products_sold`,
      )
      .get({ currency, start, end })!;
  }

  validity(table: ValidityTable, today: string): ValidityRow {
    return this.db
      .query<ValidityRow, { today: string }>(
        `SELECT COUNT(CASE WHEN ${ACTIVE} THEN 1 END) AS active,
                COUNT(CASE WHEN ${EXPIRED} THEN 1 END) AS expired,
                COUNT(CASE WHEN ${UPCOMING} THEN 1 END) AS upcoming
           FROM ${table}`,
      )
      .get({ today })!;
  }

  /** Las que no han terminado; sin inicio cuentan como si arrancaran hoy */
  upcoming(table: ValidityTable, today: string, limit: number): UpcomingRow[] {
    return this.db
      .query<UpcomingRow, { today: string; limit: number }>(
        `SELECT id, name, valid_from, valid_to FROM ${table}
          WHERE NOT (${EXPIRED})
          ORDER BY COALESCE(valid_from, $today), name, id
          LIMIT $limit`,
      )
      .all({ today, limit });
  }

  /** Cobertura y descuentos promedio de las promociones vigentes */
  promoExtras(today: string): PromoExtrasRow {
    return this.db
      .query<PromoExtrasRow, { today: string }>(
        `SELECT (SELECT COUNT(DISTINCT pp.product_id) FROM product_promos pp
                   JOIN promos ON promos.id = pp.promo_id WHERE ${ACTIVE}) AS products_covered,
                AVG(CASE WHEN discount_type = 'percentage' THEN discount_value END) AS avg_percentage,
                AVG(CASE WHEN discount_type = 'fixed' THEN discount_value END) AS avg_fixed
           FROM promos
          WHERE ${ACTIVE}`,
      )
      .get({ today })!;
  }

  /** Clientes y productos distintos en algún evento */
  eventLinks(): EventLinksRow {
    return this.db
      .query<EventLinksRow, []>(
        `SELECT (SELECT COUNT(DISTINCT customer_id) FROM event_customers) AS customers,
                (SELECT COUNT(DISTINCT product_id) FROM event_products) AS products`,
      )
      .get()!;
  }

  /** Por pedidos de todos sus insumos; desempata por nombre */
  topSuppliers(limit: number): TopSupplierRow[] {
    return this.db
      .query<TopSupplierRow, { limit: number }>(
        `SELECT s.id, s.name,
                (SELECT COUNT(*) FROM orders o JOIN supplies su ON su.id = o.supply_id
                  WHERE su.supplier_id = s.id) AS orders_count
           FROM suppliers s
          ORDER BY orders_count DESC, s.name, s.id
          LIMIT $limit`,
      )
      .all({ limit });
  }

  supplyTotals(threshold: number): SupplyTotalsRow {
    return this.db
      .query<SupplyTotalsRow, { threshold: number }>(
        `SELECT (SELECT COUNT(*) FROM suppliers) AS total_suppliers,
                COUNT(*) AS total_supplies,
                COUNT(CASE WHEN stock <= $threshold THEN 1 END) AS low_stock
           FROM supplies`,
      )
      .get({ threshold })!;
  }

  openAccounts(currency: CurrencyCode): AccountRow[] {
    return this.db
      .query<AccountRow, { currency: CurrencyCode }>(
        `SELECT id, customer_id, state, currency FROM accounts
          WHERE state <> 'FREE' AND currency = $currency ORDER BY id`,
      )
      .all({ currency });
  }
}
