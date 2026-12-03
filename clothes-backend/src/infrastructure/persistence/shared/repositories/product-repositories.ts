import type { PricingPromo } from '@/domain/pricing/pricing';
import type { CatalogRepository, ProductCategory, ProductSubcategory } from '@/domain/product/catalog';
import { photoPath } from '@/domain/product/photo';
import { Product, type ProductSnapshot, type ProductView } from '@/domain/product/product';
import { Promo, type PromoView } from '@/domain/promo/promo';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import type {
  CatalogDaoPort,
  ProductDaoPort,
  ProductRow,
  ProductViewRow,
  PromoDaoPort,
  PromoRow,
  PromoViewRow,
} from '../dao-ports/product';
import type { StatementRunner } from '../statement-runner';
import { DaoCrudRepository } from './crud-repository';

/** Filas ↔ entidades del catálogo, productos y promociones */

function productToRow(product: Product): ProductRow {
  const s = product.toSnapshot();
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    price_minor: s.priceMinor,
    currency: s.currency,
    stock: s.stock,
    state: s.state,
    category_code: s.categoryCode,
    subcategory_code: s.subcategoryCode,
    photo_key: s.photoKey,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

function productSnapshot(row: ProductRow): ProductSnapshot {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    priceMinor: row.price_minor,
    currency: row.currency,
    stock: row.stock,
    state: row.state,
    categoryCode: row.category_code,
    subcategoryCode: row.subcategory_code,
    photoKey: row.photo_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function labeled(code: string | null, label: string | null): { code: string; label: string } | null {
  return code === null ? null : { code, label: label ?? code };
}

function productView(row: ProductViewRow): ProductView {
  const { photoKey, ...snapshot } = productSnapshot(row);
  return {
    ...snapshot,
    category: labeled(row.category_code, row.category_label),
    subcategory: labeled(row.subcategory_code, row.subcategory_label),
    photoUrl: photoKey === null ? null : photoPath(row.id),
    promosCount: row.promos_count,
  };
}

function promoToRow(promo: Promo): PromoRow {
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

function promoSnapshot(row: PromoRow, productIds: string[]) {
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

function promoView(row: PromoViewRow): PromoView {
  return { ...promoSnapshot(row, JSON.parse(row.product_ids) as string[]), productsCount: row.products_count };
}

export class DaoCatalogRepository implements CatalogRepository {
  constructor(
    private readonly dao: CatalogDaoPort,
    private readonly db: StatementRunner,
  ) {}

  categories(): Promise<ProductCategory[]> {
    return this.db.run(() => this.dao.categories());
  }

  subcategories(): Promise<ProductSubcategory[]> {
    return this.db.run(async () =>
      (await this.dao.subcategories()).map((row) => ({
        code: row.code,
        categoryCode: row.category_code,
        label: row.label,
      })),
    );
  }
}

export class DaoProductRepository extends DaoCrudRepository<Product, ProductView, ProductRow, ProductViewRow, string, string> {
  constructor(dao: ProductDaoPort, db: StatementRunner) {
    super(dao, { toRow: productToRow, toEntity: (row) => Product.restore(productSnapshot(row)), toView: productView }, db);
  }
}

export class DaoPromoRepository
  extends DaoCrudRepository<Promo, PromoView, PromoRow, PromoViewRow, string, string>
  implements PromoRepository
{
  constructor(
    private readonly promos: PromoDaoPort,
    db: StatementRunner,
  ) {
    super(
      promos,
      {
        toRow: promoToRow,
        toEntity: async (row) => Promo.restore(promoSnapshot(row, await promos.productIds(row.id))),
        toView: promoView,
      },
      db,
    );
  }

  override save(promo: Promo): Promise<void> {
    const row = promoToRow(promo);
    return this.db.run(() => this.promos.save(row, promo.toSnapshot().productIds));
  }

  pricingByProduct(productIds?: readonly string[]): Promise<Map<string, PricingPromo[]>> {
    return this.db.run(async () => {
      const byProduct = new Map<string, PricingPromo[]>();
      for (const row of await this.promos.byProduct(productIds)) {
        const list = byProduct.get(row.product_id) ?? [];
        list.push(toPricing(row));
        byProduct.set(row.product_id, list);
      }
      return byProduct;
    });
  }
}
