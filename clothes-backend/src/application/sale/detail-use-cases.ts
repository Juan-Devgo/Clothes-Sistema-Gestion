import { isOwedState } from '@/domain/catalog/states';
import { getDetailAvailable, type AccountLedger } from '@/domain/ledger/ledger';
import type { AccountRecord } from '@/domain/ledger/ledger-repository';
import {
  parseAccountProducts,
  parsePaidUnits,
  type AccountProductsInput,
  type PaidUnitsInput,
} from '@/domain/sale/movements';
import type { DetailView } from '@/domain/sale/sale';
import { NotFoundError, ValidationError } from '@/domain/shared/errors';
import { formatMoney, type Minor } from '@/domain/shared/money';
import { accountOfCustomer } from '../account/account-use-cases';
import { ownSale, requireAccount, type MovementDeps } from './movement-deps';
import { priceDetails } from './price-details';

export const detailNotFound = () => new NotFoundError('No se encontró el producto.');

export interface PaidUnitsResult {
  detail: DetailView;
  /** Unidades que quedaron pagadas; el libro puede reescribir lo pedido */
  applied: number;
  /** Plata de su compra que queda por asignar */
  available: Minor;
  message: string;
}

const paidUnitsError = (message: string) => new ValidationError({ paidQuantity: [message] });

function paidUnitsMessage(name: string, quantity: number, target: number, applied: number): string {
  if (applied !== target) return `El abono cubre esta compra completa: ${name} sigue pagado.`;
  if (applied === 0) return `Se liberó el pago de ${name}.`;
  if (applied === quantity) return `${name} queda pagado.`;
  return `${applied} de ${quantity} unidades de ${name} quedan pagadas.`;
}

function availableFor(ledger: AccountLedger, detailId: string): Minor {
  const entry = ledger.byDetail[detailId];
  return entry ? getDetailAvailable(ledger, entry.detail) : 0;
}

/**
 * Productos de la cuenta: cargarlos a una compra, quitarlos y marcar cuántas
 * unidades ya se pagaron.
 *
 * Portado de `clothes/actions/account-products.ts`.
 */
export function buildDetailUseCases(deps: MovementDeps) {
  const { sales, ledgers, ledger, tx, clock } = deps;

  const find = (detailId: string): DetailView => {
    const detail = sales.findDetail(detailId);
    if (!detail) throw detailNotFound();
    return detail;
  };

  /** El detalle cuelga de la cuenta directo o llega por la venta */
  const accountOf = (detail: DetailView): AccountRecord =>
    detail.accountId
      ? requireAccount(ledgers, detail.accountId)
      : accountOfCustomer(ledgers, sales.findById(detail.saleId!)!.customerId);

  return {
    ofAccount: {
      execute: (accountId: string) => sales.detailsOfAccount(requireAccount(ledgers, accountId).id),
    },
    /** Todos se cargan a la misma compra; el libro se recalcula una vez, con todos ya cargados */
    add: {
      execute(accountId: string, input: AccountProductsInput): DetailView[] {
        const data = parseAccountProducts(input);
        return tx.run(() => {
          const account = requireAccount(ledgers, accountId);
          const sale = ownSale(sales, account, data.saleId);
          const now = clock.now();
          const details = priceDetails(deps, data.items, account.id, now).map((detail) => ({
            ...detail,
            saleId: sale.id,
            accountId: account.id,
          }));

          sales.saveDetails(details);
          ledger.sync(account, now);
          return details.map((detail) => find(detail.id));
        });
      },
    },
    /** La compra pierde ese producto; al quitar el cargo la cuenta puede quedar libre */
    delete: {
      execute(detailId: string): void {
        tx.run(() => {
          const detail = find(detailId);
          const account = accountOf(detail);
          sales.deleteDetails([detailId]);
          ledger.sync(account, clock.now());
        });
      },
    },
    /**
     * Marcar de más solo se puede con plata de *su* compra; desmarcar siempre
     * devuelve plata. Si el abono cubre la compra entera, el libro la deja
     * pagada aunque se desmarque.
     */
    setPaidUnits: {
      execute(detailId: string, input: PaidUnitsInput): PaidUnitsResult {
        const { paidQuantity: target } = parsePaidUnits(input);
        return tx.run(() => {
          const detail = find(detailId);
          if (!isOwedState(detail.state)) throw paidUnitsError('Este producto no quedó fiado: no hay nada que saldar.');
          if (target < 0 || target > detail.quantity) {
            throw paidUnitsError(`Solo se pueden marcar entre 0 y ${detail.quantity} unidades.`);
          }

          const account = accountOf(detail);
          const before = ledger.read(account);
          const current = before.byDetail[detailId]?.paidUnits ?? detail.paidQuantity;
          const cost = (target - current) * detail.unitPriceMinor;
          const available = availableFor(before, detailId);
          if (cost > available) {
            throw paidUnitsError(
              `Saldo insuficiente: faltan ${formatMoney(detail.currency, cost - available)} para pagar ${target - current} unidad(es) de esta compra.`,
            );
          }

          sales.saveDetails([{ ...detail, paidQuantity: target, updatedAt: clock.now().toISOString() }]);
          const after = ledger.sync(account, clock.now());
          const applied = after.byDetail[detailId]?.paidUnits ?? target;

          return {
            detail: find(detailId),
            applied,
            available: availableFor(after, detailId),
            message: paidUnitsMessage(detail.productName, detail.quantity, target, applied),
          };
        });
      },
    },
  };
}
