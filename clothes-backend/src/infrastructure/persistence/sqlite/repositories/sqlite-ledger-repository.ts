import type { AccountState, SaleState } from '@/domain/catalog/states';
import type { LedgerInput, PaidUnitsChange } from '@/domain/ledger/ledger';
import type { AccountRecord, LedgerRepository } from '@/domain/ledger/ledger-repository';
import type { AccountRow, LedgerDao } from '../dao/ledger-dao';

function toAccount(row: AccountRow | null): AccountRecord | null {
  return row && { id: row.id, customerId: row.customer_id, state: row.state, currency: row.currency };
}

export class SqliteLedgerRepository implements LedgerRepository {
  constructor(private readonly dao: LedgerDao) {}

  account(accountId: string): AccountRecord | null {
    return toAccount(this.dao.account(accountId));
  }

  accountOfCustomer(customerId: string): AccountRecord | null {
    return toAccount(this.dao.accountOfCustomer(customerId));
  }

  book(account: AccountRecord): LedgerInput {
    return {
      sales: this.dao.sales(account.customerId).map((row) => ({
        id: row.id,
        state: row.state,
        adjustment: row.adjustment_minor,
        currency: row.currency,
        createdAt: row.created_at,
      })),
      details: this.dao.details(account.id, account.customerId).map((row) => ({
        id: row.id,
        productId: row.product_id,
        saleId: row.sale_id,
        state: row.state,
        quantity: row.quantity,
        paidQuantity: row.paid_quantity,
        unitPrice: row.unit_price_minor,
        currency: row.currency,
        createdAt: row.created_at,
      })),
      payments: this.dao.payments(account.id).map((row) => ({
        id: row.id,
        saleId: row.sale_id,
        amount: row.amount_minor,
        currency: row.currency,
        createdAt: row.created_at,
      })),
    };
  }

  setPaidUnits(changes: readonly PaidUnitsChange[], now: Date): void {
    for (const change of changes) this.dao.setPaidQuantity(change.detailId, change.to, now.toISOString());
  }

  setSaleState(saleId: string, state: SaleState, now: Date): void {
    this.dao.setSaleState(saleId, state, now.toISOString());
  }

  setAccountState(accountId: string, state: AccountState, now: Date): void {
    this.dao.setAccountState(accountId, state, now.toISOString());
  }
}
