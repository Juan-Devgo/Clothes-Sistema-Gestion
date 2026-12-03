import { isOwedState, type DetailState } from '@/domain/catalog/states';
import { resolveProductPricing } from '@/domain/pricing/pricing';
import type { ProductRepository } from '@/domain/product/product-repository';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import type { DetailRecord } from '@/domain/sale/sale';
import { ValidationError } from '@/domain/shared/errors';
import type { IdGenerator } from '@/domain/shared/ports';

export interface PricingDeps {
  products: ProductRepository;
  promos: PromoRepository;
  ids: IdGenerator;
}

/** Detalle sin venta todavía: quien lo crea decide a cuál va */
export type PricedDetail = Omit<DetailRecord, 'saleId'>;

export interface PricedItem {
  productId: string;
  quantity: number;
  state: DetailState;
}

/**
 * Detalles nuevos con el precio de hoy y la mejor promoción vigente. Los
 * fiados se cargan a la cuenta.
 */
export async function priceDetails(
  deps: PricingDeps,
  items: readonly PricedItem[],
  accountId: string,
  now: Date,
): Promise<PricedDetail[]> {
  const productIds = [...new Set(items.map((item) => item.productId))];
  if (productIds.length === 0) return [];

  const products = new Map((await deps.products.findAll(productIds)).map((product) => [product.id, product.toSnapshot()]));
  if (products.size !== productIds.length) throw new ValidationError({ items: ['Uno de los productos no existe.'] });

  const promos = await deps.promos.pricingByProduct(productIds);
  const stamp = now.toISOString();

  return items.map((item) => {
    const product = products.get(item.productId)!;
    const pricing = resolveProductPricing(
      { price: product.priceMinor, currency: product.currency, promos: promos.get(product.id) ?? [] },
      now,
    );
    return {
      id: deps.ids.next(),
      productId: product.id,
      accountId: isOwedState(item.state) ? accountId : null,
      quantity: item.quantity,
      paidQuantity: 0,
      state: item.state,
      listPriceMinor: pricing.basePrice,
      unitPriceMinor: pricing.finalPrice,
      currency: product.currency,
      promoId: pricing.promo?.id ?? null,
      createdAt: stamp,
      updatedAt: stamp,
    };
  });
}
