import {
  applyPaidUnitsChanges,
  buildAccountLedger,
  deriveAccountStateFromLedger,
  getEffectiveSaleStateName,
  planPaidUnitsSync,
  type AccountLedger,
} from '@/domain/ledger/ledger';
import type { AccountRecord, LedgerRepository } from '@/domain/ledger/ledger-repository';

/**
 * Recalcula una cuenta a partir de su libro (cargos fiados contra abonos) y
 * guarda las proyecciones:
 *   1. las unidades que el abono cubre o que perdieron respaldo (`planPaidUnitsSync`),
 *   2. el estado efectivo de cada venta,
 *   3. el estado de la cuenta.
 *
 * Los estados registrados de los detalles no se tocan: son la base del
 * cálculo. Se llama dentro de la transacción del movimiento que lo provoca,
 * así que si algo falla no queda nada a medias.
 *
 * Portado de `syncAccountLedgerAction` en `clothes/actions/accounts.ts`.
 */
export class LedgerSync {
  constructor(private readonly ledgers: LedgerRepository) {}

  async read(account: AccountRecord): Promise<AccountLedger> {
    return buildAccountLedger(await this.ledgers.book(account), account.currency);
  }

  async sync(account: AccountRecord, now: Date): Promise<AccountLedger> {
    const book = await this.ledgers.book(account);
    let ledger = buildAccountLedger(book, account.currency);

    const changes = planPaidUnitsSync(ledger);
    if (changes.length > 0) {
      await this.ledgers.setPaidUnits(changes, now);
      ledger = buildAccountLedger({ ...book, details: applyPaidUnitsChanges(book.details, changes) }, account.currency);
    }

    for (const sale of book.sales) {
      const effective = getEffectiveSaleStateName(ledger, sale);
      if (effective !== sale.state) await this.ledgers.setSaleState(sale.id, effective, now);
    }

    const state = deriveAccountStateFromLedger(ledger, book.sales);
    if (state !== account.state) await this.ledgers.setAccountState(account.id, state, now);

    return ledger;
  }
}
