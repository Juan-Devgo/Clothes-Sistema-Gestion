import type { AccountState, SaleState } from '@/domain/catalog/states';
import type { LedgerInput, PaidUnitsChange } from '@/domain/ledger/ledger';
import type { AccountRecord, LedgerRepository } from '@/domain/ledger/ledger-repository';
import type { DetailRecord, DetailView, PaymentRecord, SaleListItem, SaleRecord } from '@/domain/sale/sale';
import type { SaleListQuery, SaleRepository } from '@/domain/sale/sale-repository';
import { toPage, type Page } from '@/domain/shared/list-query';
import type { AccountRow, DetailViewRow, LedgerDaoPort, SaleDaoPort, SaleViewRow } from '../dao-ports/sale';
import type { StatementRunner } from '../statement-runner';
import { detailFromRow, detailToRow, paymentFromRow, paymentToRow, saleFromRow, saleToRow } from './sale-mappers';

function toDetailView(row: DetailViewRow): DetailView {
  return { ...detailFromRow(row), productName: row.product_name };
}

function toListItem(row: SaleViewRow): SaleListItem {
  return {
    ...saleFromRow(row),
    customer: { id: row.customer_id, firstName: row.customer_first_name, lastName: row.customer_last_name },
    totalMinor: row.total_minor,
    paidMinor: row.paid_minor,
    productsCount: row.products_count,
    paymentsCount: row.payments_count,
  };
}

export function toAccountRecord(row: AccountRow): AccountRecord {
  return { id: row.id, customerId: row.customer_id, state: row.state, currency: row.currency };
}

export class DaoSaleRepository implements SaleRepository {
  constructor(
    private readonly dao: SaleDaoPort,
    private readonly db: StatementRunner,
  ) {}

  save(sale: SaleRecord): Promise<void> {
    const row = saleToRow(sale);
    return this.db.run(() => this.dao.table.upsert(row));
  }

  saveDetails(details: readonly DetailRecord[]): Promise<void> {
    return this.db.run(async () => {
      for (const detail of details) await this.dao.detailTable.upsert(detailToRow(detail));
    });
  }

  savePayment(payment: PaymentRecord): Promise<void> {
    const row = paymentToRow(payment);
    return this.db.run(() => this.dao.paymentTable.upsert(row));
  }

  findById(id: string): Promise<SaleRecord | null> {
    return this.db.run(async () => {
      const row = await this.dao.table.findById(id);
      return row ? saleFromRow(row) : null;
    });
  }

  findAll(ids?: readonly string[]): Promise<SaleRecord[]> {
    return this.db.run(async () => (await this.dao.table.findAll(ids)).map(saleFromRow));
  }

  findListItem(id: string): Promise<SaleListItem | null> {
    return this.db.run(async () => {
      const row = await this.dao.view.findById(id);
      return row ? toListItem(row) : null;
    });
  }

  listOfCustomer(customerId: string): Promise<SaleListItem[]> {
    return this.db.run(async () => (await this.dao.salesOfCustomer(customerId)).map(toListItem));
  }

  list(query: SaleListQuery): Promise<Page<SaleListItem>> {
    return this.db.run(async () => {
      const { rows, total } = await this.dao.view.page(query);
      return toPage(rows.map(toListItem), total, query);
    });
  }

  details(saleId: string): Promise<DetailView[]> {
    return this.db.run(async () => (await this.dao.details('sale', saleId)).map(toDetailView));
  }

  findDetail(id: string): Promise<DetailView | null> {
    return this.db.run(async () => {
      const [row] = await this.dao.details('id', id);
      return row ? toDetailView(row) : null;
    });
  }

  detailsOfAccount(accountId: string): Promise<DetailView[]> {
    return this.db.run(async () => (await this.dao.details('account', accountId)).map(toDetailView));
  }

  deleteDetails(ids: readonly string[]): Promise<number> {
    return this.db.run(() => this.dao.detailTable.deleteByIds(ids));
  }

  findPayment(id: string): Promise<PaymentRecord | null> {
    return this.db.run(async () => {
      const row = await this.dao.paymentTable.findById(id);
      return row ? paymentFromRow(row) : null;
    });
  }

  paymentsOfAccount(accountId: string): Promise<PaymentRecord[]> {
    return this.db.run(async () => (await this.dao.payments('account', accountId)).map(paymentFromRow));
  }

  deletePayment(id: string): Promise<boolean> {
    return this.db.run(async () => (await this.dao.paymentTable.deleteById(id)) > 0);
  }

  payments(saleId: string): Promise<PaymentRecord[]> {
    return this.db.run(async () => (await this.dao.payments('sale', saleId)).map(paymentFromRow));
  }

  delete(id: string): Promise<boolean> {
    return this.db.run(async () => (await this.dao.table.deleteById(id)) > 0);
  }

  deleteMany(ids: readonly string[]): Promise<number> {
    return this.db.run(() => this.dao.table.deleteByIds(ids));
  }
}

export class DaoLedgerRepository implements LedgerRepository {
  constructor(
    private readonly dao: LedgerDaoPort,
    private readonly db: StatementRunner,
  ) {}

  account(accountId: string): Promise<AccountRecord | null> {
    return this.db.run(async () => {
      const row = await this.dao.account(accountId);
      return row && toAccountRecord(row);
    });
  }

  accountOfCustomer(customerId: string): Promise<AccountRecord | null> {
    return this.db.run(async () => {
      const row = await this.dao.accountOfCustomer(customerId);
      return row && toAccountRecord(row);
    });
  }

  book(account: AccountRecord): Promise<LedgerInput> {
    return this.db.run(async () => {
      const sales = await this.dao.sales(account.customerId);
      const details = await this.dao.details(account.id, account.customerId);
      const payments = await this.dao.payments(account.id);
      return {
        sales: sales.map((row) => ({
          id: row.id,
          state: row.state,
          adjustment: row.adjustment_minor,
          currency: row.currency,
          createdAt: row.created_at,
        })),
        details: details.map((row) => ({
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
        payments: payments.map((row) => ({
          id: row.id,
          saleId: row.sale_id,
          amount: row.amount_minor,
          currency: row.currency,
          createdAt: row.created_at,
        })),
      };
    });
  }

  setPaidUnits(changes: readonly PaidUnitsChange[], now: Date): Promise<void> {
    return this.db.run(async () => {
      for (const change of changes) await this.dao.setPaidQuantity(change.detailId, change.to, now.toISOString());
    });
  }

  setSaleState(saleId: string, state: SaleState, now: Date): Promise<void> {
    return this.db.run(() => this.dao.setSaleState(saleId, state, now.toISOString()));
  }

  setAccountState(accountId: string, state: AccountState, now: Date): Promise<void> {
    return this.db.run(() => this.dao.setAccountState(accountId, state, now.toISOString()));
  }
}
