import type { AccountState, SaleState } from '@/domain/catalog/states';
import {
  DETAIL_COLUMNS,
  PAYMENT_COLUMNS,
  SALE_COLUMNS,
  type AccountRow,
  type DetailFilter,
  type DetailRow,
  type DetailViewRow,
  type LedgerDaoPort,
  type LedgerSaleRow,
  type PaymentFilter,
  type PaymentRow,
  type SaleDaoPort,
  type SaleRow,
  type SaleSearch,
  type SaleSort,
  type SaleViewRow,
} from '../../shared/dao-ports/sale';
import { SALE_VIEW_SQL } from '../../shared/views';
import type { PostgresDatabase } from '../postgres-database';
import { Table } from './table';
import { ordered, View } from './view';

const DETAIL_WHERE: Record<DetailFilter, string> = { id: 'd.id', sale: 'd.sale_id', account: 'd.account_id' };

const PAYMENT_WHERE: Record<PaymentFilter, string> = { sale: 'sale_id', account: 'account_id' };

const PAYMENTS_SQL = `SELECT ${PAYMENT_COLUMNS.join(', ')} FROM account_payments`;

/** Acceso a `sales`, `product_details` y `account_payments`. Solo SQL. */
export class SaleDao implements SaleDaoPort {
  readonly table: Table<SaleRow>;
  readonly view: View<SaleViewRow, SaleSearch, SaleSort>;
  readonly detailTable: Table<DetailRow>;
  readonly paymentTable: Table<PaymentRow>;

  constructor(private readonly db: PostgresDatabase) {
    this.table = new Table(db, 'sales', SALE_COLUMNS, 'created_at DESC');
    this.view = new View(db, {
      sql: SALE_VIEW_SQL,
      search: { customer: `customer_first_name || ' ' || customer_last_name`, description: 'description' },
      sort: { createdAt: 'created_at', totalMinor: 'total_minor', state: 'state', method: 'method' },
      defaultOrder: ordered('created_at', 'DESC'),
    });
    this.detailTable = new Table(db, 'product_details', DETAIL_COLUMNS, 'created_at');
    this.paymentTable = new Table(db, 'account_payments', PAYMENT_COLUMNS, 'created_at');
  }

  salesOfCustomer(customerId: string): Promise<SaleViewRow[]> {
    return this.view.findWhere('customer_id = :customerId', { customerId });
  }

  details(by: DetailFilter, id: string): Promise<DetailViewRow[]> {
    return this.db.all<DetailViewRow>(
      `SELECT ${DETAIL_COLUMNS.map((column) => `d.${column}`).join(', ')}, p.name AS product_name
         FROM product_details d
         JOIN products p ON p.id = d.product_id
        WHERE ${DETAIL_WHERE[by]} = :id
        ORDER BY d.created_at, d.id`,
      { id },
    );
  }

  payments(by: PaymentFilter, id: string): Promise<PaymentRow[]> {
    return this.db.all<PaymentRow>(`${PAYMENTS_SQL} WHERE ${PAYMENT_WHERE[by]} = :id ORDER BY created_at, id`, { id });
  }
}

const ACCOUNT_SQL = 'SELECT id, customer_id, state, currency FROM accounts';

/** Lo que lee y escribe el libro de cuentas. Solo SQL. */
export class LedgerDao implements LedgerDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  account(id: string): Promise<AccountRow | null> {
    return this.db.get<AccountRow>(`${ACCOUNT_SQL} WHERE id = :id`, { id });
  }

  accountOfCustomer(customerId: string): Promise<AccountRow | null> {
    return this.db.get<AccountRow>(`${ACCOUNT_SQL} WHERE customer_id = :customerId`, { customerId });
  }

  sales(customerId: string): Promise<LedgerSaleRow[]> {
    return this.db.all<LedgerSaleRow>(
      `SELECT id, state, adjustment_minor, currency, created_at
         FROM sales WHERE customer_id = :customerId ORDER BY created_at, id`,
      { customerId },
    );
  }

  /** Los de las ventas del cliente y los cargados directo a su cuenta */
  details(accountId: string, customerId: string): Promise<DetailRow[]> {
    return this.db.all<DetailRow>(
      `SELECT ${DETAIL_COLUMNS.join(', ')}
         FROM product_details
        WHERE account_id = :accountId
           OR sale_id IN (SELECT id FROM sales WHERE customer_id = :customerId)
        ORDER BY created_at, id`,
      { accountId, customerId },
    );
  }

  payments(accountId: string): Promise<PaymentRow[]> {
    return this.db.all<PaymentRow>(`${PAYMENTS_SQL} WHERE account_id = :accountId ORDER BY created_at, id`, {
      accountId,
    });
  }

  async setPaidQuantity(id: string, paidQuantity: number, now: string): Promise<void> {
    await this.db.run('UPDATE product_details SET paid_quantity = :paidQuantity, updated_at = :now WHERE id = :id', {
      id,
      paidQuantity,
      now,
    });
  }

  async setSaleState(id: string, state: SaleState, now: string): Promise<void> {
    await this.db.run('UPDATE sales SET state = :state, updated_at = :now WHERE id = :id', { id, state, now });
  }

  async setAccountState(id: string, state: AccountState, now: string): Promise<void> {
    await this.db.run('UPDATE accounts SET state = :state, updated_at = :now WHERE id = :id', { id, state, now });
  }
}
