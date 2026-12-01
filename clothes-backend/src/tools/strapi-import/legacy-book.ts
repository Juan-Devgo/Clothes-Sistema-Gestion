import { SALE_STATES, type DetailState } from '@/domain/catalog/states';
import {
  applyPaidUnitsChanges,
  buildAccountLedger,
  planPaidUnitsSync,
  type AccountLedger,
  type LedgerInput,
  type PaidUnitsChange,
} from '@/domain/ledger/ledger';
import { resolveProductPricing, type PricingPromo, type PromoPricing } from '@/domain/pricing/pricing';
import { isCurrencyCode, toMinorUnits, type CurrencyCode, type Minor } from '@/domain/shared/money';
import type { StrapiAccount, StrapiData, StrapiDetail, StrapiProduct, StrapiPromo } from './strapi-source';

/**
 * Reglas de la app anterior que la migración necesita en dos lados: para
 * fijar el precio de cada detalle al importar y para armar, directo desde
 * Strapi, el libro contra el que se concilia la base nueva.
 */

/** Pesos (o dólares) con decimales → unidades mínimas; `exact` es falso si el redondeo cambió el valor */
export function toMinor(major: number): { minor: Minor; exact: boolean } {
  const minor = toMinorUnits(major);
  return { minor, exact: Math.abs(major * 100 - minor) < 1e-6 };
}

export function currencyOf(value: string | null): CurrencyCode {
  return isCurrencyCode(value) ? value : 'COP';
}

/** El descuento de la promo en el formato del dominio; `null` si Strapi no lo trae completo */
export function pricingPromo(promo: StrapiPromo): PricingPromo | null {
  const discount = promo.discount;
  if (!discount || !(discount.value > 0)) return null;
  if (discount.type !== 'percentage' && discount.type !== 'fixed') return null;
  return {
    id: promo.documentId,
    name: promo.name,
    discountType: discount.type,
    discountValue: discount.type === 'percentage' ? Math.round(discount.value) : toMinor(discount.value).minor,
    validFrom: promo.validFrom,
    validTo: promo.validTo,
  };
}

/**
 * Precio de un detalle como lo calculaba la app anterior: el precio actual del
 * producto con la promoción vigente el día del detalle (o el de su venta).
 */
export function detailPricing(
  detail: StrapiDetail,
  product: StrapiProduct,
  promos: ReadonlyMap<number, PricingPromo>,
  saleDate: string | null,
): PromoPricing {
  return resolveProductPricing(
    {
      price: toMinor(product.price ?? 0).minor,
      currency: currencyOf(product.currency),
      promos: product.promoIds.flatMap((id) => promos.get(id) ?? []),
    },
    detail.createdAt || saleDate || detail.updatedAt,
  );
}

/** Unidades pagadas acotadas a la cantidad, como las leía la app anterior */
export function paidUnits(detail: StrapiDetail): number {
  return Math.max(0, Math.min(detail.paidQuantity ?? 0, detail.quantity ?? 0));
}

export function detailState(detail: StrapiDetail): DetailState {
  return SALE_STATES.is(detail.state) ? detail.state : 'PAID';
}

/** El libro de una cuenta de Strapi, con los ids de documento de Strapi */
export interface LegacyBook {
  account: StrapiAccount;
  customerName: string;
  ledger: AccountLedger;
  /** Ajustes de unidades pagadas que la app anterior habría hecho al sincronizar */
  changes: PaidUnitsChange[];
}

/**
 * Libros de todas las cuentas con cliente, leídos de Strapi tal como los
 * armaba la app anterior: los detalles de la cuenta y los de las ventas del
 * cliente, sus abonos y sus ventas. Las unidades pagadas se acotan a la
 * cantidad y se sincronizan como lo hacía `syncAccountLedgerAction`.
 */
export function legacyBooks(data: StrapiData): LegacyBook[] {
  const promos = new Map(data.promos.flatMap((promo) => {
    const pricing = pricingPromo(promo);
    return pricing ? [[promo.id, pricing] as const] : [];
  }));
  const products = new Map(data.products.map((product) => [product.id, product]));
  const customers = new Map(data.customers.map((customer) => [customer.id, customer]));
  const sales = new Map(data.sales.map((sale) => [sale.id, sale]));
  const seen = new Set<number>();

  return data.accounts.flatMap((account) => {
    const customer = account.customerId === null ? undefined : customers.get(account.customerId);
    // Una sola cuenta por cliente: la primera, igual que en la importación
    if (!customer || seen.has(customer.id)) return [];
    seen.add(customer.id);

    const ownSales = data.sales.filter((sale) => sale.customerId === customer.id);
    const saleIds = new Set(ownSales.map((sale) => sale.id));
    const details = data.details.filter(
      (detail) =>
        detail.productId !== null &&
        products.has(detail.productId) &&
        (detail.accountId === account.id || (detail.saleId !== null && saleIds.has(detail.saleId))) &&
        (detail.quantity ?? 0) > 0,
    );

    const input: LedgerInput = {
      sales: ownSales.map((sale) => ({
        id: sale.documentId,
        state: SALE_STATES.is(sale.state) ? sale.state : 'PAID',
        adjustment: toMinor(sale.adjustment ?? 0).minor,
        currency: currencyOf(sale.currency),
        createdAt: sale.createdAt,
      })),
      details: details.map((detail) => {
        const product = products.get(detail.productId!)!;
        const sale = detail.saleId === null ? undefined : sales.get(detail.saleId);
        return {
          id: detail.documentId,
          productId: product.documentId,
          saleId: sale?.documentId ?? null,
          state: detailState(detail),
          quantity: detail.quantity!,
          paidQuantity: paidUnits(detail),
          unitPrice: detailPricing(detail, product, promos, sale?.createdAt ?? null).finalPrice,
          currency: currencyOf(product.currency),
          createdAt: detail.createdAt,
        };
      }),
      payments: data.payments
        .filter((payment) => payment.accountId === account.id && (payment.amount ?? 0) > 0)
        .map((payment) => ({
          id: payment.documentId,
          saleId: payment.saleId === null ? null : (sales.get(payment.saleId)?.documentId ?? null),
          amount: toMinor(payment.amount!).minor,
          currency: currencyOf(payment.currency),
          createdAt: payment.createdAt,
        })),
    };

    const currency = currencyOf(account.currency);
    let ledger = buildAccountLedger(input, currency);
    const changes = planPaidUnitsSync(ledger);
    if (changes.length > 0) {
      ledger = buildAccountLedger({ ...input, details: applyPaidUnitsChanges(input.details, changes) }, currency);
    }
    return [{ account, customerName: `${customer.firstName} ${customer.lastName}`, ledger, changes }];
  });
}
