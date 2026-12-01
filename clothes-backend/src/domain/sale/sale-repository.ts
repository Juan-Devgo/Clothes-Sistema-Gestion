import type { ListQueryOf, Page } from '@/domain/shared/list-query';
import type { DetailRecord, DetailView, PaymentRecord, SALE_LIST, SaleListItem, SaleRecord } from './sale';

export type SaleListQuery = ListQueryOf<typeof SALE_LIST>;

/** Ventas con sus detalles y abonos. Escribir aquí no recalcula el libro: eso es de `LedgerSync`. */
export interface SaleRepository {
  /** Inserta o reemplaza. @throws ForeignKeyError si el cliente no existe */
  save(sale: SaleRecord): void;
  /** Inserta o reemplaza. @throws ForeignKeyError si un producto no existe */
  saveDetails(details: readonly DetailRecord[]): void;
  /** Inserta o reemplaza */
  savePayment(payment: PaymentRecord): void;

  findById(id: string): SaleRecord | null;
  findAll(ids?: readonly string[]): SaleRecord[];
  findListItem(id: string): SaleListItem | null;
  /** Compras de un cliente, de la más nueva a la más vieja */
  listOfCustomer(customerId: string): SaleListItem[];
  list(query: SaleListQuery): Page<SaleListItem>;
  details(saleId: string): DetailView[];
  payments(saleId: string): PaymentRecord[];

  findDetail(id: string): DetailView | null;
  /** Los cargados a la cuenta (los fiados), del más viejo al más nuevo */
  detailsOfAccount(accountId: string): DetailView[];
  deleteDetails(ids: readonly string[]): number;

  findPayment(id: string): PaymentRecord | null;
  paymentsOfAccount(accountId: string): PaymentRecord[];
  deletePayment(id: string): boolean;

  /** Borra la venta con sus detalles y abonos. `true` si existía. */
  delete(id: string): boolean;
  deleteMany(ids: readonly string[]): number;
}
