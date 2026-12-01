import type { Database } from 'bun:sqlite';
import type { AccountState, SaleState } from '@/domain/catalog/states';
import type { CurrencyCode } from '@/domain/shared/money';
import { DETAIL_COLUMNS, PAYMENT_COLUMNS, type DetailRow, type PaymentRow, type SaleRow } from './sale-dao';

export interface AccountRow {
  id: string;
  customer_id: string;
  state: AccountState;
  currency: CurrencyCode;
}

type LedgerSaleRow = Pick<SaleRow, 'id' | 'state' | 'adjustment_minor' | 'currency' | 'created_at'>;

const ACCOUNT_SQL = 'SELECT id, customer_id, state, currency FROM accounts';

/** Lo que lee y escribe el libro de cuentas. Solo SQL. */
export class LedgerDao {
  constructor(private readonly db: Database) {}

  account(id: string): AccountRow | null {
    return this.db.query<AccountRow, { id: string }>(`${ACCOUNT_SQL} WHERE id = $id`).get({ id });
  }

  accountOfCustomer(customerId: string): AccountRow | null {
    return this.db
      .query<AccountRow, { customerId: string }>(`${ACCOUNT_SQL} WHERE customer_id = $customerId`)
      .get({ customerId });
  }

  sales(customerId: string): LedgerSaleRow[] {
    return this.db
      .query<LedgerSaleRow, { customerId: string }>(
        `SELECT id, state, adjustment_minor, currency, created_at
           FROM sales WHERE customer_id = $customerId ORDER BY created_at, id`,
      )
      .all({ customerId });
  }

  /** Los de las ventas del cliente y los cargados directo a su cuenta */
  details(accountId: string, customerId: string): DetailRow[] {
    return this.db
      .query<DetailRow, { accountId: string; customerId: string }>(
        `SELECT ${DETAIL_COLUMNS.join(', ')}
           FROM product_details
          WHERE account_id = $accountId
             OR sale_id IN (SELECT id FROM sales WHERE customer_id = $customerId)
          ORDER BY created_at, id`,
      )
      .all({ accountId, customerId });
  }

  payments(accountId: string): PaymentRow[] {
    return this.db
      .query<PaymentRow, { accountId: string }>(
        `SELECT ${PAYMENT_COLUMNS.join(', ')} FROM account_payments WHERE account_id = $accountId ORDER BY created_at, id`,
      )
      .all({ accountId });
  }

  setPaidQuantity(id: string, paidQuantity: number, now: string): void {
    this.db
      .query('UPDATE product_details SET paid_quantity = $paidQuantity, updated_at = $now WHERE id = $id')
      .run({ id, paidQuantity, now });
  }

  setSaleState(id: string, state: SaleState, now: string): void {
    this.db.query('UPDATE sales SET state = $state, updated_at = $now WHERE id = $id').run({ id, state, now });
  }

  setAccountState(id: string, state: AccountState, now: string): void {
    this.db.query('UPDATE accounts SET state = $state, updated_at = $now WHERE id = $id').run({ id, state, now });
  }
}
