import { photoPath } from '@/domain/product/photo';
import { Product, type ProductSnapshot, type ProductView } from '@/domain/product/product';
import type { ProductRepository } from '@/domain/product/product-repository';
import type { ProductDao, ProductRow, ProductViewRow } from '../dao/product-dao';
import { SqliteCrudRepository } from './sqlite-crud-repository';

function toRow(product: Product): ProductRow {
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

function toSnapshot(row: ProductRow): ProductSnapshot {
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

function toView(row: ProductViewRow): ProductView {
  const { photoKey, ...snapshot } = toSnapshot(row);
  return {
    ...snapshot,
    category: labeled(row.category_code, row.category_label),
    subcategory: labeled(row.subcategory_code, row.subcategory_label),
    photoUrl: photoKey === null ? null : photoPath(row.id),
    promosCount: row.promos_count,
  };
}

export class SqliteProductRepository
  extends SqliteCrudRepository<Product, ProductView, ProductRow, ProductViewRow, string, string>
  implements ProductRepository
{
  constructor(dao: ProductDao) {
    super(dao, { toRow, toEntity: (row) => Product.restore(toSnapshot(row)), toView });
  }
}
