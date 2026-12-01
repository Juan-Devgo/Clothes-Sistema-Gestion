import { LOOSE_BUCKET_ID, type AccountLedger } from '@/domain/ledger/ledger';
import { paymentOverflowMessage } from '@/domain/ledger/payment-rules';
import {
  parseNewPayment,
  parsePaymentChanges,
  type NewPaymentInput,
  type PaymentChangesInput,
} from '@/domain/sale/movements';
import type { PaymentRecord } from '@/domain/sale/sale';
import { NotFoundError, ValidationError } from '@/domain/shared/errors';
import { DEFAULT_CURRENCY, type Minor } from '@/domain/shared/money';
import { ownSale, requireAccount, type MovementDeps } from '../sale/movement-deps';

export const paymentNotFound = () => new NotFoundError('Pago no encontrado.');

function checkFits(ledger: AccountLedger, payment: Pick<PaymentRecord, 'saleId'>, amount: Minor, alreadyPaid = 0): void {
  const overflow = paymentOverflowMessage(ledger, payment.saleId ?? LOOSE_BUCKET_ID, amount, alreadyPaid);
  if (overflow) throw new ValidationError({ amountMinor: [overflow] });
}

/**
 * Abonos a una cuenta. Cada uno paga una compra (o los productos sueltos) y no
 * puede pasarse de lo que esta debe; la compra que abona no cambia al editar.
 *
 * Portado de `clothes/actions/account-payments.ts`.
 */
export function buildPaymentUseCases({ sales, ledgers, ledger, tx, clock, ids }: MovementDeps) {
  const find = (paymentId: string): PaymentRecord => {
    const payment = sales.findPayment(paymentId);
    if (!payment) throw paymentNotFound();
    return payment;
  };

  return {
    list: {
      execute: (accountId: string) => sales.paymentsOfAccount(requireAccount(ledgers, accountId).id),
    },
    create: {
      execute(accountId: string, input: NewPaymentInput): PaymentRecord {
        const data = parseNewPayment(input);
        return tx.run(() => {
          const account = requireAccount(ledgers, accountId);
          if (data.saleId) ownSale(sales, account, data.saleId);
          checkFits(ledger.read(account), data, data.amountMinor);

          const stamp = clock.now().toISOString();
          const payment: PaymentRecord = {
            id: ids.next(),
            accountId: account.id,
            saleId: data.saleId,
            method: data.method,
            amountMinor: data.amountMinor,
            currency: DEFAULT_CURRENCY,
            createdAt: stamp,
            updatedAt: stamp,
          };
          sales.savePayment(payment);
          ledger.sync(account, clock.now());
          return payment;
        });
      },
    },
    update: {
      execute(paymentId: string, input: PaymentChangesInput): PaymentRecord {
        const changes = parsePaymentChanges(input);
        return tx.run(() => {
          const payment = find(paymentId);
          const account = requireAccount(ledgers, payment.accountId);
          // Lo que este pago ya aportaba vuelve a estar disponible para el monto nuevo
          if (changes.amountMinor !== undefined) {
            checkFits(ledger.read(account), payment, changes.amountMinor, payment.amountMinor);
          }

          const updated: PaymentRecord = {
            ...payment,
            amountMinor: changes.amountMinor ?? payment.amountMinor,
            method: changes.method ?? payment.method,
            updatedAt: clock.now().toISOString(),
          };
          sales.savePayment(updated);
          ledger.sync(account, clock.now());
          return updated;
        });
      },
    },
    /** Al quitar el abono la deuda vuelve a subir y se sueltan las unidades que pagaba */
    delete: {
      execute(paymentId: string): void {
        tx.run(() => {
          const payment = find(paymentId);
          sales.deletePayment(paymentId);
          ledger.sync(requireAccount(ledgers, payment.accountId), clock.now());
        });
      },
    },
  };
}
