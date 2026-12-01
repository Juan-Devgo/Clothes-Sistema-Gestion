import type { PricingPromo } from '@/domain/pricing/pricing';
import { Promo, type PromoView } from '@/domain/promo/promo';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import type { PromoDao, PromoRow, PromoViewRow } from '../dao/promo-dao';
import { translateConstraintViolation } from '../sqlite-errors';
import { SqliteCrudRepository } from './sqlite-crud-repository';

function toRow(promo: Promo): PromoRow {
  const s = promo.toSnapshot();
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    discount_type: s.discountType,
    discount_value: s.discountValue,
    valid_from: s.validFrom,
    valid_to: s.validTo,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

function toSnapshot(row: PromoRow, productIds: string[]) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    discountType: row.discount_type,
    discountValue: row.discount_value,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    productIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPricing(row: PromoRow): PricingPromo {
  return {
    id: row.id,
    name: row.name,
    discountType: row.discount_type,
    discountValue: row.discount_value,
    validFrom: row.valid_from,
    validTo: row.valid_to,
  };
}

function toView(row: PromoViewRow): PromoView {
  return { ...toSnapshot(row, JSON.parse(row.product_ids) as string[]), productsCount: row.products_count };
}

export class SqlitePromoRepository
  extends SqliteCrudRepository<Promo, PromoView, PromoRow, PromoViewRow, string, string>
  implements PromoRepository
{
  constructor(private readonly promos: PromoDao) {
    super(promos, {
      toRow,
      toEntity: (row) => Promo.restore(toSnapshot(row, promos.productIds(row.id))),
      toView,
    });
  }

  override save(promo: Promo): void {
    const row = toRow(promo);
    translateConstraintViolation(() => this.promos.save(row, promo.toSnapshot().productIds));
  }

  pricingByProduct(productIds?: readonly string[]): Map<string, PricingPromo[]> {
    const byProduct = new Map<string, PricingPromo[]>();
    for (const row of this.promos.byProduct(productIds)) {
      const list = byProduct.get(row.product_id) ?? [];
      list.push(toPricing(row));
      byProduct.set(row.product_id, list);
    }
    return byProduct;
  }
}
