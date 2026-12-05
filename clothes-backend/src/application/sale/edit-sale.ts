import { isOwedState } from '@/domain/catalog/states';
import type { AccountRecord } from '@/domain/ledger/ledger-repository';
import { parseSaleChanges, parseSaleNote, type SaleChangesInput, type SaleNoteInput } from '@/domain/sale/movements';
import { METHOD_REQUIRED, saleNeedsMethod, type DetailRecord, type SaleRecord, type SaleView } from '@/domain/sale/sale';
import { BUSINESS_TIME_ZONE } from '@/domain/shared/dates';
import { NotFoundError, ValidationError } from '@/domain/shared/errors';
import { accountOfCustomer } from '../account/account-use-cases';
import type { MovementDeps } from './movement-deps';
import { priceDetails } from './price-details';

type SaleItems = NonNullable<ReturnType<typeof parseSaleChanges>['items']>;

export interface EditSaleDeps extends MovementDeps {
  view: (saleId: string) => Promise<SaleView>;
  notFound: () => NotFoundError;
}

/** `1 jul 2026`, en la zona del negocio */
function formatDay(date: Date): string {
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: BUSINESS_TIME_ZONE });
}

/**
 * Editar una venta. Si trae `items`, la lista queda exactamente así: los que
 * traen `id` conservan su precio fijado y sus unidades pagadas (hasta la nueva
 * cantidad), los nuevos toman el precio de hoy y los que faltan se quitan.
 *
 * La app anterior borraba y recreaba todos los detalles, con lo que perdían
 * las unidades marcadas como pagadas.
 */
export class UpdateSale {
  constructor(private readonly deps: EditSaleDeps) {}

  async execute(saleId: string, input: SaleChangesInput): Promise<SaleView> {
    const changes = parseSaleChanges(input);

    await this.deps.tx.run(async () => {
      const sale = await this.find(saleId);
      const account = await accountOfCustomer(this.deps.ledgers, sale.customerId);
      const now = this.deps.clock.now();

      const method = changes.method === undefined ? sale.method : changes.method;
      if (method === null && saleNeedsMethod(await this.statesAfter(sale, changes.items))) {
        throw new ValidationError({ method: [METHOD_REQUIRED] });
      }

      if (changes.items) await this.replaceItems(sale, changes.items, account, now);
      await this.deps.sales.save({
        ...sale,
        method,
        description: changes.description ?? sale.description,
        adjustmentMinor: changes.adjustmentMinor ?? sale.adjustmentMinor,
        updatedAt: now.toISOString(),
      });
      await this.deps.ledger.sync(account, now);
    });

    return this.deps.view(saleId);
  }

  private async find(saleId: string): Promise<SaleRecord> {
    const sale = await this.deps.sales.findById(saleId);
    if (!sale) throw this.deps.notFound();
    return sale;
  }

  /** Estados registrados que tendrá la venta: los de la edición o, sin ella, los que ya tiene */
  private async statesAfter(sale: SaleRecord, items: SaleItems | undefined) {
    if (items) return items.map((item) => item.state);
    return (await this.deps.sales.details(sale.id)).map((detail) => detail.state);
  }

  private async replaceItems(sale: SaleRecord, items: SaleItems, account: AccountRecord, now: Date): Promise<void> {
    const current = new Map((await this.deps.sales.details(sale.id)).map((detail) => [detail.id, detail]));
    const stamp = now.toISOString();

    const kept: DetailRecord[] = items.flatMap(({ id, quantity, state }) => {
      if (id === undefined) return [];
      const detail = current.get(id);
      if (!detail) throw new ValidationError({ items: ['Uno de los productos no es de esta compra.'] });
      const owed = isOwedState(state);
      return [
        {
          ...detail,
          quantity,
          state,
          accountId: owed ? account.id : null,
          paidQuantity: owed ? Math.min(detail.paidQuantity, quantity) : 0,
          updatedAt: stamp,
        },
      ];
    });

    const priced = await priceDetails(
      this.deps,
      items.filter((item) => item.id === undefined),
      account.id,
      now,
    );
    const fresh = priced.map((detail) => ({ ...detail, saleId: sale.id }));

    const keptIds = new Set(kept.map((detail) => detail.id));
    await this.deps.sales.deleteDetails([...current.keys()].filter((id) => !keptIds.has(id)));
    await this.deps.sales.saveDetails([...kept, ...fresh]);
  }
}

/**
 * La descripción de una venta es un historial: cada nota se anexa al final con
 * la fecha y los productos que entraron; nunca se reemplaza. Solo escribe la
 * descripción, así no puede pisar montos ni estados.
 */
export class AppendSaleNote {
  constructor(private readonly deps: EditSaleDeps) {}

  async execute(saleId: string, input: SaleNoteInput): Promise<SaleView> {
    const note = parseSaleNote(input);
    const sale = await this.deps.sales.findById(saleId);
    if (!sale) throw this.deps.notFound();

    const now = this.deps.clock.now();
    const products = note.productNames.filter(Boolean);
    const entry = [
      `Actualización del ${formatDay(now)}:`,
      ...(products.length > 0 ? ['Se agregan los siguientes productos:', ...products.map((name) => `* ${name}`)] : []),
      note.description,
    ].join('\n');

    await this.deps.sales.save({
      ...sale,
      description: sale.description ? `${sale.description}\n${entry}` : entry,
      updatedAt: now.toISOString(),
    });
    return this.deps.view(saleId);
  }
}
