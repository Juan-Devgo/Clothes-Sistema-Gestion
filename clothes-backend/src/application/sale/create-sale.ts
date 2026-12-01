import { isOwedState } from '@/domain/catalog/states';
import type { AccountLedger } from '@/domain/ledger/ledger';
import { getSalePending } from '@/domain/ledger/ledger';
import type { AccountRecord, LedgerRepository } from '@/domain/ledger/ledger-repository';
import { paymentOverflowMessage } from '@/domain/ledger/payment-rules';
import type { ProductRepository } from '@/domain/product/product-repository';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import {
  parseNewSale,
  saleStateOf,
  type CreateSaleInput,
  type NewSale,
  type SaleRecord,
  type SaleView,
} from '@/domain/sale/sale';
import type { SaleRepository } from '@/domain/sale/sale-repository';
import { ValidationError } from '@/domain/shared/errors';
import { DEFAULT_CURRENCY } from '@/domain/shared/money';
import { accountOfCustomer } from '../account/account-use-cases';
import type { UseCaseDeps } from '../shared/crud';
import type { LedgerSync } from '../ledger/ledger-sync';
import { priceDetails, type PricedDetail } from './price-details';

export interface CreateSaleResult {
  /** La venta que el usuario debe ver: la del día, o la compra abierta si todo se fue a ella */
  sale: SaleView;
  /** Compra abierta que recibió lo fiado, si la había */
  mergedIntoSaleId: string | null;
  mergedCount: number;
}

export interface CreateSaleDeps extends UseCaseDeps {
  sales: SaleRepository;
  products: ProductRepository;
  promos: PromoRepository;
  ledgers: LedgerRepository;
  ledger: LedgerSync;
  view: (saleId: string) => SaleView;
}

/**
 * Compra fiada más vieja del cliente que sigue con algo pendiente. Lo nuevo
 * que se lleve fiado se suma a ella en vez de abrir otra deuda aparte, que es
 * como se lleva la cuenta en el negocio.
 */
function openOwedSale(ledger: AccountLedger) {
  return (
    ledger.bucketList
      .flatMap((bucket) => (bucket.sale ? [bucket.sale] : []))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .find((sale) => isOwedState(sale.state) && getSalePending(ledger, sale) > 0) ?? null
  );
}

/**
 * Crear una venta, con su primer abono si lo hay, en una sola transacción.
 *
 * Portado de `createSaleAction` (y la fusión `mergeOwedDetailsIntoOpenSale`)
 * de `clothes/actions/sales.ts`: lo de contado se queda en la venta del día y
 * lo fiado va a la compra abierta. Si no queda nada de contado, la venta del
 * día no se crea y su ajuste y su nota pasan a la compra abierta.
 */
export class CreateSale {
  constructor(private readonly deps: CreateSaleDeps) {}

  execute(input: CreateSaleInput): CreateSaleResult {
    const sale = parseNewSale(input);
    const now = this.deps.clock.now();

    const placed = this.deps.tx.run(() => {
      const account = accountOfCustomer(this.deps.ledgers, sale.customerId);
      const details = priceDetails(this.deps, sale.items, account.id, now);
      const owed = details.filter((detail) => isOwedState(detail.state));
      const target = owed.length > 0 ? openOwedSale(this.deps.ledger.read(account)) : null;

      const result = this.place(sale, details, target?.id ?? null, now);
      if (sale.firstPayment) this.pay(sale.firstPayment, account, result.owedSaleId, now);
      this.deps.ledger.sync(account, now);

      return { ...result, mergedIntoSaleId: target?.id ?? null, mergedCount: target ? owed.length : 0 };
    });

    return {
      sale: this.deps.view(placed.saleId),
      mergedIntoSaleId: placed.mergedIntoSaleId,
      mergedCount: placed.mergedCount,
    };
  }

  /** Guarda la venta del día (si le queda algo) y reparte los detalles */
  private place(sale: NewSale, details: PricedDetail[], targetId: string | null, now: Date) {
    const kept = targetId ? details.filter((detail) => !isOwedState(detail.state)) : details;
    const stamp = now.toISOString();
    const saleId = kept.length > 0 ? this.deps.ids.next() : targetId!;

    if (kept.length > 0) {
      this.deps.sales.save({
        id: saleId,
        customerId: sale.customerId,
        method: sale.method,
        state: saleStateOf(kept.map((detail) => detail.state)),
        adjustmentMinor: sale.adjustmentMinor,
        currency: DEFAULT_CURRENCY,
        description: sale.description,
        createdAt: stamp,
        updatedAt: stamp,
      });
    } else {
      this.deps.sales.save(this.absorb(this.deps.sales.findById(saleId)!, sale, stamp));
    }

    this.deps.sales.saveDetails(
      details.map((detail) => ({
        ...detail,
        saleId: targetId && isOwedState(detail.state) ? targetId : saleId,
      })),
    );

    const hasOwed = details.some((detail) => isOwedState(detail.state));
    return { saleId, owedSaleId: hasOwed ? (targetId ?? saleId) : null };
  }

  /** La compra abierta se queda con el ajuste y la nota de la venta que no se creó */
  private absorb(target: SaleRecord, sale: NewSale, stamp: string): SaleRecord {
    const description = [target.description, sale.description].filter(Boolean).join('\n');
    return {
      ...target,
      adjustmentMinor: target.adjustmentMinor + sale.adjustmentMinor,
      description,
      updatedAt: stamp,
    };
  }

  /** El primer abono va a la compra que quedó con lo fiado y no puede pasarse de su deuda */
  private pay(
    payment: NonNullable<NewSale['firstPayment']>,
    account: AccountRecord,
    saleId: string | null,
    now: Date,
  ): void {
    if (!saleId) {
      throw new ValidationError({ firstPayment: ['La venta no deja deuda: no hace falta un pago inicial.'] });
    }

    const overflow = paymentOverflowMessage(this.deps.ledger.read(account), saleId, payment.amountMinor);
    if (overflow) throw new ValidationError({ firstPayment: [overflow] });

    const stamp = now.toISOString();
    this.deps.sales.savePayment({
      id: this.deps.ids.next(),
      accountId: account.id,
      saleId,
      method: payment.method,
      amountMinor: payment.amountMinor,
      currency: DEFAULT_CURRENCY,
      createdAt: stamp,
      updatedAt: stamp,
    });
  }
}
