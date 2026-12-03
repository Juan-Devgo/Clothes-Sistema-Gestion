import type { AccountRecord, LedgerRepository } from '@/domain/ledger/ledger-repository';
import type { ProductRepository } from '@/domain/product/product-repository';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import type { SaleRecord } from '@/domain/sale/sale';
import type { SaleRepository } from '@/domain/sale/sale-repository';
import { ValidationError } from '@/domain/shared/errors';
import { accountNotFound } from '../account/account-use-cases';
import type { LedgerSync } from '../ledger/ledger-sync';
import type { UseCaseDeps } from '../shared/crud';

/** Lo que necesitan los casos de uso que mueven una cuenta */
export interface MovementDeps extends UseCaseDeps {
  sales: SaleRepository;
  products: ProductRepository;
  promos: PromoRepository;
  ledgers: LedgerRepository;
  ledger: LedgerSync;
}

export async function requireAccount(ledgers: LedgerRepository, accountId: string): Promise<AccountRecord> {
  const account = await ledgers.account(accountId);
  if (!account) throw accountNotFound();
  return account;
}

/** La compra debe existir y ser del dueño de la cuenta */
export async function ownSale(sales: SaleRepository, account: AccountRecord, saleId: string): Promise<SaleRecord> {
  const sale = await sales.findById(saleId);
  if (sale?.customerId !== account.customerId) {
    throw new ValidationError({ saleId: ['La compra no es de este cliente.'] });
  }
  return sale;
}
