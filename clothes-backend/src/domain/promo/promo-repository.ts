import type { PricingPromo } from '@/domain/pricing/pricing';
import type { ListQueryOf } from '@/domain/shared/list-query';
import type { BulkRepository, CrudRepository } from '@/domain/shared/repository';
import type { Promo, PROMO_LIST, PromoView } from './promo';

export interface PromoRepository
  extends CrudRepository<Promo, PromoView, ListQueryOf<typeof PROMO_LIST>>,
    BulkRepository<Promo> {
  /**
   * Guarda la promoción y reemplaza sus productos.
   * @throws ForeignKeyError si un producto no existe (y no guarda nada)
   */
  save(promo: Promo): Promise<void>;

  /** Promociones de cada producto (de todos, o de `productIds`), para calcular precios */
  pricingByProduct(productIds?: readonly string[]): Promise<Map<string, PricingPromo[]>>;
}
