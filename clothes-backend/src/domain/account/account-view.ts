import type { AccountState } from '@/domain/catalog/states';
import type { AccountLedger, LedgerBucket } from '@/domain/ledger/ledger';
import type { AccountRecord } from '@/domain/ledger/ledger-repository';
import type { SaleBalance } from '@/domain/sale/sale';
import type { CurrencyCode, Minor } from '@/domain/shared/money';

/** Un bolsillo de la cuenta: una compra fiada, o los productos sueltos (`saleId: null`) */
export interface BucketView extends SaleBalance {
  id: string;
  saleId: string | null;
  /** Fecha del cargo más viejo */
  date: string;
}

export interface AccountView {
  id: string;
  customerId: string;
  state: AccountState;
  currency: CurrencyCode;
  /** Deuda vigente: lo pendiente menos lo abonado, bolsillo por bolsillo */
  balance: Minor;
  totalCharged: Minor;
  totalPaid: Minor;
  /** Abonos que todavía no se asignaron a ningún producto */
  available: Minor;
  overpaid: Minor;
  /** Del más viejo al más nuevo */
  buckets: BucketView[];
}

const EMPTY: SaleBalance = {
  charge: 0,
  settled: 0,
  pending: 0,
  paid: 0,
  available: 0,
  balance: 0,
  overpaid: 0,
  adjustment: 0,
};

export function balanceOf(bucket: LedgerBucket | undefined): SaleBalance {
  if (!bucket) return EMPTY;
  const { charge, settled, pending, paid, available, balance, overpaid, adjustment } = bucket;
  return { charge, settled, pending, paid, available, balance, overpaid, adjustment };
}

export function accountView(account: AccountRecord, ledger: AccountLedger): AccountView {
  return {
    ...account,
    balance: ledger.balance,
    totalCharged: ledger.totalCharged,
    totalPaid: ledger.totalPaid,
    available: ledger.available,
    overpaid: ledger.overpaid,
    buckets: ledger.bucketList.map((bucket) => ({
      id: bucket.id,
      saleId: bucket.saleId,
      date: bucket.date,
      ...balanceOf(bucket),
    })),
  };
}
