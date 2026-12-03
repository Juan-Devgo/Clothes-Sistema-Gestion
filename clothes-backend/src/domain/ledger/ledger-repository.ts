import type { AccountState, SaleState } from '@/domain/catalog/states';
import type { CurrencyCode } from '@/domain/shared/money';
import type { LedgerInput, PaidUnitsChange } from './ledger';

export interface AccountRecord {
  id: string;
  customerId: string;
  state: AccountState;
  currency: CurrencyCode;
}

/**
 * Lo que el libro de cuentas lee y escribe. Solo escribe proyecciones: las
 * unidades pagadas y los estados efectivos de ventas y cuenta.
 */
export interface LedgerRepository {
  account(accountId: string): Promise<AccountRecord | null>;
  accountOfCustomer(customerId: string): Promise<AccountRecord | null>;
  /** Ventas del cliente, sus detalles, los sueltos de la cuenta y sus abonos */
  book(account: AccountRecord): Promise<LedgerInput>;
  setPaidUnits(changes: readonly PaidUnitsChange[], now: Date): Promise<void>;
  setSaleState(saleId: string, state: SaleState, now: Date): Promise<void>;
  setAccountState(accountId: string, state: AccountState, now: Date): Promise<void>;
}
