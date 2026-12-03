import type { AccountRecord } from '@/domain/ledger/ledger-repository';
import type { CurrencyCode } from '@/domain/shared/money';
import type { DashboardFigures, DashboardQuery } from './dashboard';

/** Lecturas agregadas del panel. Solo lee. */
export interface DashboardRepository {
  figures(query: DashboardQuery): Promise<DashboardFigures>;
  /**
   * Cuentas que deben algo (estado distinto de `FREE`) en esa moneda. Su deuda
   * sale del libro, que no se puede sumar en SQL.
   */
  openAccounts(currency: CurrencyCode): Promise<AccountRecord[]>;
}
