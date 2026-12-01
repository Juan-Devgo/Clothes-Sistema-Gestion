import {
  bucketUnit,
  buildDashboard,
  dashboardWindow,
  parseDashboardParams,
  type DashboardData,
  type DashboardParamsInput,
} from '@/domain/dashboard/dashboard';
import type { DashboardRepository } from '@/domain/dashboard/dashboard-repository';
import type { Clock, TransactionRunner } from '@/domain/shared/ports';
import type { LedgerSync } from '../ledger/ledger-sync';

export interface DashboardDeps {
  dashboard: DashboardRepository;
  ledger: LedgerSync;
  clock: Clock;
  tx: TransactionRunner;
}

/**
 * Cifras del panel de control para un rango. La base agrega casi todo; la
 * deuda vigente se lee del libro de cada cuenta abierta, igual que la vista de
 * la cuenta, para que el panel nunca muestre otra cifra.
 *
 * Todo se lee en una transacción: así las cifras salen de la misma foto de la base.
 */
export class GetDashboard {
  constructor(private readonly deps: DashboardDeps) {}

  execute(input: DashboardParamsInput): DashboardData {
    const params = parseDashboardParams(input);
    const window = dashboardWindow(params.range, this.deps.clock.now());

    return this.deps.tx.run(() => {
      const figures = this.deps.dashboard.figures({
        currency: params.currency,
        window,
        unit: bucketUnit(params.range),
        stockLowThreshold: params.stockLowThreshold,
      });
      const debt = this.deps.dashboard
        .openAccounts(params.currency)
        .reduce((total, account) => total + this.deps.ledger.read(account).balance, 0);

      return buildDashboard(params, window, figures, debt);
    });
  }
}
