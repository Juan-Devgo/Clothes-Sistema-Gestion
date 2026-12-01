import type { DetailRecord, DetailView, PaymentRecord, SaleListItem, SaleRecord } from '@/domain/sale/sale';
import type { SaleListQuery, SaleRepository } from '@/domain/sale/sale-repository';
import { toPage, type Page } from '@/domain/shared/list-query';
import type { DetailViewRow, SaleDao, SaleViewRow } from '../dao/sale-dao';
import { translateConstraintViolation } from '../sqlite-errors';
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

export class SqliteSaleRepository implements SaleRepository {
  constructor(private readonly dao: SaleDao) {}

  save(sale: SaleRecord): void {
    translateConstraintViolation(() => this.dao.table.upsert(saleToRow(sale)));
  }

  saveDetails(details: readonly DetailRecord[]): void {
    translateConstraintViolation(() => {
      for (const detail of details) this.dao.detailTable.upsert(detailToRow(detail));
    });
  }

  savePayment(payment: PaymentRecord): void {
    translateConstraintViolation(() => this.dao.paymentTable.upsert(paymentToRow(payment)));
  }

  findById(id: string): SaleRecord | null {
    const row = this.dao.table.findById(id);
    return row ? saleFromRow(row) : null;
  }

  findAll(ids?: readonly string[]): SaleRecord[] {
    return this.dao.table.findAll(ids).map(saleFromRow);
  }

  findListItem(id: string): SaleListItem | null {
    const row = this.dao.view.findById(id);
    return row ? toListItem(row) : null;
  }

  listOfCustomer(customerId: string): SaleListItem[] {
    return this.dao.view.findWhere('customer_id = $customerId', { customerId }).map(toListItem);
  }

  list(query: SaleListQuery): Page<SaleListItem> {
    const { rows, total } = this.dao.view.page(query);
    return toPage(rows.map(toListItem), total, query);
  }

  details(saleId: string): DetailView[] {
    return this.dao.detailsWhere('d.sale_id = $id', saleId).map(toDetailView);
  }

  findDetail(id: string): DetailView | null {
    const [row] = this.dao.detailsWhere('d.id = $id', id);
    return row ? toDetailView(row) : null;
  }

  detailsOfAccount(accountId: string): DetailView[] {
    return this.dao.detailsWhere('d.account_id = $id', accountId).map(toDetailView);
  }

  deleteDetails(ids: readonly string[]): number {
    return this.dao.detailTable.deleteByIds(ids);
  }

  findPayment(id: string): PaymentRecord | null {
    const row = this.dao.paymentTable.findById(id);
    return row ? paymentFromRow(row) : null;
  }

  paymentsOfAccount(accountId: string): PaymentRecord[] {
    return this.dao.paymentsWhere('account_id = $id', accountId).map(paymentFromRow);
  }

  deletePayment(id: string): boolean {
    return this.dao.paymentTable.deleteById(id) > 0;
  }

  payments(saleId: string): PaymentRecord[] {
    return this.dao.paymentsWhere('sale_id = $id', saleId).map(paymentFromRow);
  }

  delete(id: string): boolean {
    return this.dao.table.deleteById(id) > 0;
  }

  deleteMany(ids: readonly string[]): number {
    return this.dao.table.deleteByIds(ids);
  }
}
