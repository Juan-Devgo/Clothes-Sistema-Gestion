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

  const view = async (saleId: string): Promise<SaleView> => {
    const item = await sales.findListItem(saleId);
    if (!item) throw saleNotFound();
    const book = await ledger.read(await accountOfCustomer(ledgers, item.customerId));
    return {
      ...item,
      details: await sales.details(saleId),
      payments: await sales.payments(saleId),
      ledger: balanceOf(book.buckets[saleId]),
    };
  };

  /** Borrar ventas borra sus detalles y abonos; luego se recalculan las cuentas tocadas */
  const remove = (found: SaleRecord[], work: () => Promise<number>): Promise<number> =>
    tx.run(async () => {
      const deleted = await work();
      const now = clock.now();
      for (const customerId of new Set(found.map((sale) => sale.customerId))) {
        await ledger.sync(await accountOfCustomer(ledgers, customerId), now);
      }
      return deleted;
    });

  return {
    list: { execute: (query: SaleListQuery) => sales.list(query) },
    /** Pestaña "Compras" de la cuenta; 404 si el cliente no existe */
    ofCustomer: {
      execute: async (customerId: string): Promise<SaleListItem[]> => {
        await accountOfCustomer(ledgers, customerId);
        return sales.listOfCustomer(customerId);
      },
    },
    get: { execute: view },
    create: new CreateSale({ ...deps, view }),
    update: new UpdateSale({ ...deps, view, notFound: saleNotFound }),
    appendNote: new AppendSaleNote({ ...deps, view, notFound: saleNotFound }),
    delete: {
      async execute(saleId: string): Promise<void> {
        const sale = await sales.findById(saleId);
        if (!sale) throw saleNotFound();
        await remove([sale], async () => Number(await sales.delete(saleId)));
      },
    },
    deleteMany: {
      execute: async (ids: readonly string[]) => ({
        deleted: await remove(await sales.findAll(ids), () => sales.deleteMany(ids)),
      }),
    },
    // Como el listado (cliente, total, abonado) para que el Excel se entienda solo
    export: {
      execute: async (ids?: readonly string[]): Promise<SaleListItem[]> => {
        const items: SaleListItem[] = [];
        for (const sale of await sales.findAll(ids)) {
          const item = await sales.findListItem(sale.id);
          if (item) items.push(item);
        }
        return items;
      },
    },
    methods: { execute: () => catalogOptions(PAYMENT_METHODS) },
    states: { execute: () => catalogOptions(SALE_STATES) },
  };
}
