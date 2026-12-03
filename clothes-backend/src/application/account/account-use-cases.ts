import { accountView, type AccountView } from '@/domain/account/account-view';
import type { CustomerRepository } from '@/domain/customer/customer-repository';
import type { AccountRecord, LedgerRepository } from '@/domain/ledger/ledger-repository';
import { buildSaleSummary, type SaleSummary } from '@/domain/ledger/sale-summary';
import type { SaleRepository } from '@/domain/sale/sale-repository';
import { NotFoundError } from '@/domain/shared/errors';
import { customerNotFound } from '../customer/customer-use-cases';
import type { LedgerSync } from '../ledger/ledger-sync';

export const accountNotFound = () => new NotFoundError('Cuenta no encontrada.');

/** La cuenta del cliente; todo cliente tiene una desde que se crea */
export async function accountOfCustomer(ledgers: LedgerRepository, customerId: string): Promise<AccountRecord> {
  const account = await ledgers.accountOfCustomer(customerId);
  if (!account) throw customerNotFound();
  return account;
}

/** Resumen de una compra (o de los sueltos) con el saldo del libro, para cuadrarlo */
export interface AccountSummary extends SaleSummary {
  saleId: string | null;
  balance: number;
}

/** Lo que el resumen necesita leer además del libro: nombres de cliente y productos */
export interface SummaryDeps {
  customers: Pick<CustomerRepository, 'findView'>;
  sales: Pick<SaleRepository, 'detailsOfAccount'>;
}

/** Cuentas: solo lectura; se mueven con ventas y abonos */
export function buildAccountUseCases(ledgers: LedgerRepository, ledger: LedgerSync, { customers, sales }: SummaryDeps) {
  const view = async (account: AccountRecord): Promise<AccountView> => accountView(account, await ledger.read(account));

  return {
    get: {
      async execute(accountId: string): Promise<AccountView> {
        const account = await ledgers.account(accountId);
        if (!account) throw accountNotFound();
        return view(account);
      },
    },
    ofCustomer: {
      execute: async (customerId: string): Promise<AccountView> => view(await accountOfCustomer(ledgers, customerId)),
    },
    /** Un resumen por bolsillo, del más nuevo al más viejo: casi siempre se informa el último */
    summaries: {
      async execute(accountId: string): Promise<AccountSummary[]> {
        const account = await ledgers.account(accountId);
        if (!account) throw accountNotFound();
        const customer = await customers.findView(account.customerId);
        if (!customer) throw customerNotFound();
        const details = await sales.detailsOfAccount(account.id);
        const names = new Map(details.map((detail) => [detail.productId, detail.productName]));
        return (await ledger.read(account))
          .bucketList.map((bucket) => ({
            saleId: bucket.saleId,
            balance: bucket.balance,
            ...buildSaleSummary(bucket, customer, names),
          }))
          .reverse();
      },
    },
  };
}
