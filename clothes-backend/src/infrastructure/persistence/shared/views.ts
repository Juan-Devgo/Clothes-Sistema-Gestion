import { CUSTOMER_COLUMNS, EVENT_COLUMNS } from './dao-ports/customer';
import { PRODUCT_COLUMNS } from './dao-ports/product';
import { SALE_COLUMNS } from './dao-ports/sale';
import { SUPPLIER_COLUMNS, SUPPLY_COLUMNS } from './dao-ports/supplier';

/**
 * SQL de las vistas de listado que se escribe igual en SQLite y en Postgres.
 * Lo usan los `View` de los dos `dao/`. Las sumas se pasan a `BIGINT`: en
 * Postgres `SUM(bigint)` es `numeric` (texto para `Bun.sql`); en SQLite el
 * `CAST` a entero no cambia nada.
 */

const prefixed = (alias: string, columns: readonly string[]) => columns.map((column) => `${alias}.${column}`).join(', ');

// El conteo de pedidos se calcula: son los de todos los insumos del proveedor
export const SUPPLIER_VIEW_SQL = `
  SELECT ${prefixed('s', SUPPLIER_COLUMNS)},
         l.name AS location_name,
         l.label AS location_label,
         (SELECT COUNT(*) FROM orders o JOIN supplies su ON su.id = o.supply_id
           WHERE su.supplier_id = s.id) AS orders_count
    FROM suppliers s
    LEFT JOIN locations l ON l.id = s.location_id`;

export const SUPPLY_VIEW_SQL = `
  SELECT ${prefixed('su', SUPPLY_COLUMNS)},
         sp.name AS supplier_name,
         (SELECT COUNT(*) FROM orders o WHERE o.supply_id = su.id) AS orders_count
    FROM supplies su
    LEFT JOIN suppliers sp ON sp.id = su.supplier_id`;

export const CUSTOMER_VIEW_SQL = `
  SELECT ${prefixed('c', CUSTOMER_COLUMNS)},
         a.id AS account_id,
         a.state AS account_state
    FROM customers c
    LEFT JOIN accounts a ON a.customer_id = c.id`;

export const EVENT_VIEW_SQL = `
  SELECT ${prefixed('e', EVENT_COLUMNS)},
         (SELECT COUNT(*) FROM event_customers ec WHERE ec.event_id = e.id) AS customers_count,
         (SELECT COUNT(*) FROM event_products ep WHERE ep.event_id = e.id) AS products_count
    FROM events e`;

export const PRODUCT_VIEW_SQL = `
  SELECT ${prefixed('p', PRODUCT_COLUMNS)},
         c.label AS category_label,
         s.label AS subcategory_label,
         (SELECT COUNT(*) FROM product_promos pp WHERE pp.product_id = p.id) AS promos_count
    FROM products p
    LEFT JOIN product_categories c ON c.code = p.category_code
    LEFT JOIN product_subcategories s ON s.code = p.subcategory_code`;

/** Total de la venta: productos a su precio fijado más el ajuste */
export const SALE_TOTAL_SQL = `s.adjustment_minor + COALESCE(
           (SELECT CAST(SUM(d.unit_price_minor * d.quantity) AS BIGINT) FROM product_details d WHERE d.sale_id = s.id), 0
         )`;

export const SALE_VIEW_SQL = `
  SELECT ${prefixed('s', SALE_COLUMNS)},
         c.first_name AS customer_first_name,
         c.last_name AS customer_last_name,
         ${SALE_TOTAL_SQL} AS total_minor,
         COALESCE((SELECT CAST(SUM(p.amount_minor) AS BIGINT) FROM account_payments p WHERE p.sale_id = s.id), 0) AS paid_minor,
         (SELECT COUNT(*) FROM product_details d WHERE d.sale_id = s.id) AS products_count,
         (SELECT COUNT(*) FROM account_payments p WHERE p.sale_id = s.id) AS payments_count
    FROM sales s
    JOIN customers c ON c.id = s.customer_id`;
