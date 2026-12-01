import { balanceOf } from '@/domain/account/account-view';
import { PAYMENT_METHODS, SALE_STATES } from '@/domain/catalog/states';
import type { SaleListItem, SaleRecord, SaleView } from '@/domain/sale/sale';
import type { SaleListQuery } from '@/domain/sale/sale-repository';
import { NotFoundError } from '@/domain/shared/errors';
import { accountOfCustomer } from '../account/account-use-cases';
import { CreateSale } from './create-sale';
import { AppendSaleNote, UpdateSale } from './edit-sale';
import type { MovementDeps } from './movement-deps';

export const saleNotFound = () => new NotFoundError('Venta no encontrada.');

export type SaleDeps = MovementDeps;

/** `{ code, label, description }` de un catálogo fijo del dominio */
function catalogOptions(catalog: { values: readonly string[]; entries: Record<string, { label: string; description: string }> }) {
  return catalog.values.map((code) => ({ code, ...catalog.entries[code]! }));
}

/**
 * Ventas. Todo lo que mueve plata o cargos recalcula el libro de la cuenta en
 * la misma transacción (ver `LedgerSync`).
 */
export function buildSaleUseCases(deps: SaleDeps) {
  const { sales, ledgers, ledger, tx, clock } = deps;

  const view = (saleId: string): SaleView => {
    const item = sales.findListItem(saleId);
    if (!item) throw saleNotFound();
    const book = ledger.read(accountOfCustomer(ledgers, item.customerId));
    return { ...item, details: sales.details(saleId), payments: sales.payments(saleId), ledger: balanceOf(book.buckets[saleId]) };
  };

  /** Borrar ventas borra sus detalles y abonos; luego se recalculan las cuentas tocadas */
  const remove = (found: SaleRecord[], work: () => number): number =>
    tx.run(() => {
      const deleted = work();
      const now = clock.now();
      for (const customerId of new Set(found.map((sale) => sale.customerId))) {
        ledger.sync(accountOfCustomer(ledgers, customerId), now);
      }
      return deleted;
    });

  return {
    list: { execute: (query: SaleListQuery) => sales.list(query) },
    /** Pestaña "Compras" de la cuenta; 404 si el cliente no existe */
    ofCustomer: {
      execute: (customerId: string): SaleListItem[] => {
        accountOfCustomer(ledgers, customerId);
        return sales.listOfCustomer(customerId);
      },
    },
    get: { execute: view },
    create: new CreateSale({ ...deps, view }),
    update: new UpdateSale({ ...deps, view, notFound: saleNotFound }),
    appendNote: new AppendSaleNote({ ...deps, view, notFound: saleNotFound }),
    delete: {
      execute(saleId: string): void {
        const sale = sales.findById(saleId);
        if (!sale) throw saleNotFound();
        remove([sale], () => Number(sales.delete(saleId)));
      },
    },
    deleteMany: {
      execute: (ids: readonly string[]) => ({ deleted: remove(sales.findAll(ids), () => sales.deleteMany(ids)) }),
    },
    // Como el listado (cliente, total, abonado) para que el Excel se entienda solo
    export: {
      execute: (ids?: readonly string[]): SaleListItem[] =>
        sales.findAll(ids).flatMap((sale) => sales.findListItem(sale.id) ?? []),
    },
    methods: { execute: () => catalogOptions(PAYMENT_METHODS) },
    states: { execute: () => catalogOptions(SALE_STATES) },
  };
}
