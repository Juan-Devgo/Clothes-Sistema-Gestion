import type { Database } from 'bun:sqlite';
import type { DetailState, PaymentMethod, SaleState } from '@/domain/catalog/states';
import type { SALE_LIST } from '@/domain/sale/sale';
import type { CurrencyCode } from '@/domain/shared/money';
import { Table } from './table';
import { View } from './view';

export interface SaleRow {
  id: string;
  customer_id: string;
  method: PaymentMethod;
  state: SaleState;
  adjustment_minor: number;
  currency: CurrencyCode;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface SaleViewRow extends SaleRow {
  customer_first_name: string;
  customer_last_name: string;
  total_minor: number;
  paid_minor: number;
  products_count: number;
  payments_count: number;
}

export interface DetailRow {
  id: string;
  product_id: string;
  sale_id: string | null;
  account_id: string | null;
  quantity: number;
  paid_quantity: number;
  state: DetailState;
  list_price_minor: number;
  unit_price_minor: number;
  currency: CurrencyCode;
  promo_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DetailViewRow extends DetailRow {
  product_name: string;
}

export interface PaymentRow {
  id: string;
  account_id: string;
  sale_id: string | null;
  method: PaymentMethod;
  amount_minor: number;
  currency: CurrencyCode;
  created_at: string;
  updated_at: string;
}

type Search = (typeof SALE_LIST.searchable)[number];
type Sort = (typeof SALE_LIST.sortable)[number];

const SALE_COLUMNS = [
  'id',
  'customer_id',
  'method',
  'state',
  'adjustment_minor',
  'currency',
  'description',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof SaleRow)[];

export const DETAIL_COLUMNS = [
  'id',
  'product_id',
  'sale_id',
  'account_id',
  'quantity',
  'paid_quantity',
  'state',
  'list_price_minor',
  'unit_price_minor',
  'currency',
  'promo_id',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof DetailRow)[];

export const PAYMENT_COLUMNS = [
  'id',
  'account_id',
  'sale_id',
  'method',
  'amount_minor',
  'currency',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof PaymentRow)[];

const VIEW_SQL = `
  SELECT ${SALE_COLUMNS.map((column) => `s.${column}`).join(', ')},
         c.first_name AS customer_first_name,
         c.last_name AS customer_last_name,
         s.adjustment_minor + COALESCE(
           (SELECT SUM(d.unit_price_minor * d.quantity) FROM product_details d WHERE d.sale_id = s.id), 0
         ) AS total_minor,
         COALESCE((SELECT SUM(p.amount_minor) FROM account_payments p WHERE p.sale_id = s.id), 0) AS paid_minor,
         (SELECT COUNT(*) FROM product_details d WHERE d.sale_id = s.id) AS products_count,
         (SELECT COUNT(*) FROM account_payments p WHERE p.sale_id = s.id) AS payments_count
    FROM sales s
    JOIN customers c ON c.id = s.customer_id`;

/** Acceso a `sales`, `product_details` y `account_payments`. Solo SQL. */
export class SaleDao {
  readonly table: Table<SaleRow>;
  readonly view: View<SaleViewRow, Search, Sort>;
  readonly detailTable: Table<DetailRow>;
  readonly paymentTable: Table<PaymentRow>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'sales', SALE_COLUMNS, 'created_at DESC');
    this.view = new View(db, {
      sql: VIEW_SQL,
      search: { customer: `customer_first_name || ' ' || customer_last_name`, description: 'description' },
      sort: { createdAt: 'created_at', totalMinor: 'total_minor', state: 'state', method: 'method' },
      defaultOrder: 'created_at DESC',
    });
    this.detailTable = new Table(db, 'product_details', DETAIL_COLUMNS, 'created_at');
    this.paymentTable = new Table(db, 'account_payments', PAYMENT_COLUMNS, 'created_at');
  }

  /** Detalles con el nombre del producto; `where` filtra por `$id` sobre `d` */
  detailsWhere(where: 'd.id = $id' | 'd.sale_id = $id' | 'd.account_id = $id', id: string): DetailViewRow[] {
    return this.db
      .query<DetailViewRow, { id: string }>(
        `SELECT ${DETAIL_COLUMNS.map((column) => `d.${column}`).join(', ')}, p.name AS product_name
           FROM product_details d
           JOIN products p ON p.id = d.product_id
          WHERE ${where}
          ORDER BY d.created_at, d.id`,
      )
      .all({ id });
  }

  /** Abonos de una compra o de una cuenta, del más viejo al más nuevo */
  paymentsWhere(where: 'sale_id = $id' | 'account_id = $id', id: string): PaymentRow[] {
    return this.db
      .query<PaymentRow, { id: string }>(
        `SELECT ${PAYMENT_COLUMNS.join(', ')} FROM account_payments WHERE ${where} ORDER BY created_at, id`,
      )
      .all({ id });
  }
}
