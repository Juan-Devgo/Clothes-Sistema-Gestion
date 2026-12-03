import type { Database } from 'bun:sqlite';
import {
  DETAIL_COLUMNS,
  PAYMENT_COLUMNS,
  SALE_COLUMNS,
  type DetailFilter,
  type DetailRow,
  type DetailViewRow,
  type PaymentFilter,
  type PaymentRow,
  type SaleDaoPort,
  type SaleRow,
  type SaleSearch as Search,
  type SaleSort as Sort,
  type SaleViewRow,
} from '../../shared/dao-ports/sale';
import { Table } from './table';
import { View } from './view';
import { SALE_VIEW_SQL } from '../../shared/views';

const DETAIL_WHERE: Record<DetailFilter, string> = { id: 'd.id', sale: 'd.sale_id', account: 'd.account_id' };

const PAYMENT_WHERE: Record<PaymentFilter, string> = { sale: 'sale_id', account: 'account_id' };

/** Acceso a `sales`, `product_details` y `account_payments`. Solo SQL. */
export class SaleDao implements SaleDaoPort {
  readonly table: Table<SaleRow>;
  readonly view: View<SaleViewRow, Search, Sort>;
  readonly detailTable: Table<DetailRow>;
  readonly paymentTable: Table<PaymentRow>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'sales', SALE_COLUMNS, 'created_at DESC');
    this.view = new View(db, {
      sql: SALE_VIEW_SQL,
      search: { customer: `customer_first_name || ' ' || customer_last_name`, description: 'description' },
      sort: { createdAt: 'created_at', totalMinor: 'total_minor', state: 'state', method: 'method' },
      defaultOrder: 'created_at DESC',
    });
    this.detailTable = new Table(db, 'product_details', DETAIL_COLUMNS, 'created_at');
    this.paymentTable = new Table(db, 'account_payments', PAYMENT_COLUMNS, 'created_at');
  }

  salesOfCustomer(customerId: string): SaleViewRow[] {
    return this.view.findWhere('customer_id = $customerId', { customerId });
  }

  details(by: DetailFilter, id: string): DetailViewRow[] {
    return this.db
      .query<DetailViewRow, { id: string }>(
        `SELECT ${DETAIL_COLUMNS.map((column) => `d.${column}`).join(', ')}, p.name AS product_name
           FROM product_details d
           JOIN products p ON p.id = d.product_id
          WHERE ${DETAIL_WHERE[by]} = $id
          ORDER BY d.created_at, d.id`,
      )
      .all({ id });
  }

  payments(by: PaymentFilter, id: string): PaymentRow[] {
    return this.db
      .query<PaymentRow, { id: string }>(
        `SELECT ${PAYMENT_COLUMNS.join(', ')} FROM account_payments WHERE ${PAYMENT_WHERE[by]} = $id ORDER BY created_at, id`,
      )
      .all({ id });
  }
}
