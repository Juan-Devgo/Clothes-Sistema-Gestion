import type { ListQueryOf, Page } from '@/domain/shared/list-query';
import type { DetailRecord, DetailView, PaymentRecord, SALE_LIST, SaleListItem, SaleRecord } from './sale';

export type SaleListQuery = ListQueryOf<typeof SALE_LIST>;

/** Ventas con sus detalles y abonos. Escribir aquí no recalcula el libro: eso es de `LedgerSync`. */
export interface SaleRepository {
  /** Inserta o reemplaza. @throws ForeignKeyError si el cliente no existe */
  save(sale: SaleRecord): Promise<void>;
  /** Inserta o reemplaza. @throws ForeignKeyError si un producto no existe */
  saveDetails(details: readonly DetailRecord[]): Promise<void>;
  /** Inserta o reemplaza */
  savePayment(payment: PaymentRecord): Promise<void>;

  findById(id: string): Promise<SaleRecord | null>;
  findAll(ids?: readonly string[]): Promise<SaleRecord[]>;
  findListItem(id: string): Promise<SaleListItem | null>;
  /** Compras de un cliente, de la más nueva a la más vieja */
  listOfCustomer(customerId: string): Promise<SaleListItem[]>;
  list(query: SaleListQuery): Promise<Page<SaleListItem>>;
  details(saleId: string): Promise<DetailView[]>;
  payments(saleId: string): Promise<PaymentRecord[]>;

  findDetail(id: string): Promise<DetailView | null>;
  /** Los cargados a la cuenta (los fiados), del más viejo al más nuevo */
  detailsOfAccount(accountId: string): Promise<DetailView[]>;
  deleteDetails(ids: readonly string[]): Promise<number>;

  findPayment(id: string): Promise<PaymentRecord | null>;
  paymentsOfAccount(accountId: string): Promise<PaymentRecord[]>;
  deletePayment(id: string): Promise<boolean>;

  /** Borra la venta con sus detalles y abonos. `true` si existía. */
  delete(id: string): Promise<boolean>;
  deleteMany(ids: readonly string[]): Promise<number>;
}
