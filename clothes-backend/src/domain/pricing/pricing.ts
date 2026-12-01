/**
 * Precios con promoción
 *
 * Una promoción descuenta sobre el precio de lista de sus productos, pero solo
 * los días en que está vigente (`validFrom`–`validTo`, extremos incluidos).
 * Si varias vigentes cubren el mismo producto se aplica la que más descuenta;
 * no se acumulan.
 *
 * El precio que resulta se **fija en el detalle** al momento de vender (ver
 * `product_details.unit_price_minor`): después, cambiar el producto o la
 * promoción no altera lo que ya se vendió.
 */

import { isValidRangeOn, type DayKey } from '@/domain/shared/dates';
import { roundToCurrencyStep, type CurrencyCode, type Minor } from '@/domain/shared/money';

export type DiscountType = 'percentage' | 'fixed';

/** Lo que el cálculo necesita de una promoción */
export interface PricingPromo {
  id: string;
  name: string;
  discountType: DiscountType;
  /** `percentage`: porcentaje entero (26 = 26 %). `fixed`: unidades mínimas */
  discountValue: number;
  validFrom: DayKey | null;
  validTo: DayKey | null;
}

/** Lo que el cálculo necesita de un producto */
export interface PricingProduct {
  price: Minor;
  currency: CurrencyCode;
  promos: PricingPromo[];
}

export interface PromoPricing {
  /** Precio de lista */
  basePrice: Minor;
  /** Precio ya descontado; nunca negativo */
  finalPrice: Minor;
  /** `basePrice - finalPrice` */
  discount: Minor;
  /** Promoción aplicada, o `null` si ninguna estaba vigente */
  promo: PricingPromo | null;
  hasDiscount: boolean;
  currency: CurrencyCode;
}

export function isPromoValidOn(promo: PricingPromo, date: string | Date): boolean {
  return isValidRangeOn(promo.validFrom, promo.validTo, date);
}

/**
 * Lo que descuenta una promoción sobre un precio. Nunca más que el precio, y
 * redondeado al paso de la moneda (pesos enteros, centavos de dólar).
 */
export function getPromoDiscountAmount(
  promo: PricingPromo,
  price: Minor,
  currency: CurrencyCode,
): Minor {
  const value = promo.discountValue;
  if (!(value > 0) || !(price > 0)) return 0;

  const raw =
    promo.discountType === 'percentage' ? (price * Math.min(value, 100)) / 100 : value;

  return Math.min(roundToCurrencyStep(raw, currency), price);
}

/** Promociones sin repetir, en el orden en que llegan */
function uniquePromos(promos: PricingPromo[]): PricingPromo[] {
  const seen = new Set<string>();
  return promos.filter((promo) => {
    if (seen.has(promo.id)) return false;
    seen.add(promo.id);
    return true;
  });
}

/** La promoción vigente que más descuenta; ante un empate, la primera */
export function getApplicablePromo(
  price: Minor,
  currency: CurrencyCode,
  promos: PricingPromo[],
  date: string | Date,
): PricingPromo | null {
  let best: PricingPromo | null = null;
  let bestDiscount = 0;

  for (const promo of uniquePromos(promos)) {
    if (!isPromoValidOn(promo, date)) continue;

    const discount = getPromoDiscountAmount(promo, price, currency);
    if (discount > bestDiscount) {
      best = promo;
      bestDiscount = discount;
    }
  }

  return best;
}

/** Precio de un producto en una fecha, con y sin promoción */
export function resolveProductPricing(
  product: PricingProduct,
  date: string | Date,
): PromoPricing {
  const { price, currency } = product;
  const promo = getApplicablePromo(price, currency, product.promos, date);
  const discount = promo ? getPromoDiscountAmount(promo, price, currency) : 0;

  return {
    basePrice: price,
    finalPrice: price - discount,
    discount,
    promo,
    hasDiscount: discount > 0,
    currency,
  };
}
