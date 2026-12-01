import { formatMoney, type Minor } from '@/domain/shared/money';
import { getPaymentMaxAmount, LOOSE_BUCKET_ID, type AccountLedger } from './ledger';

/**
 * Un abono no puede pasarse de lo que debe **su** compra.
 *
 * El tope es por bolsillo, no por cuenta: subir un pago viejo hasta cubrir la
 * deuda de hoy es justo lo que se quiere impedir, porque esa plata pertenece a
 * una compra que ya quedó saldada.
 *
 * `alreadyPaid` es lo que el propio pago ya aportaba (al editar): esa plata ya
 * está descontada del saldo de su compra, así que vuelve a estar disponible.
 *
 * Devuelve el mensaje de error, o `null` si el monto cabe. Portado de
 * `checkPaymentFitsDebt` en `clothes/actions/account-payments.ts`.
 */
export function paymentOverflowMessage(
  ledger: AccountLedger,
  bucketId: string,
  amount: Minor,
  alreadyPaid: Minor = 0,
): string | null {
  const max = getPaymentMaxAmount(ledger, bucketId, alreadyPaid);
  if (amount <= max) return null;

  if (max <= 0) {
    return bucketId === LOOSE_BUCKET_ID
      ? 'Los productos sueltos de esta cuenta no tienen deuda pendiente.'
      : 'Esta compra ya está saldada: no se puede abonar más.';
  }
  if (alreadyPaid > 0 && max <= alreadyPaid) {
    return 'Esta compra ya está cubierta: el pago solo puede bajarse. Registra un pago nuevo para la deuda actual.';
  }
  return `El monto supera lo que debe esta compra. Máximo permitido: ${formatMoney(ledger.currency, max)}.`;
}
