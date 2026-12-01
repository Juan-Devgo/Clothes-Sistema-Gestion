import type { CatalogRepository, ProductCategory, ProductSubcategory } from '@/domain/product/catalog';
import type { CatalogDao } from '../dao/catalog-dao';

export class SqliteCatalogRepository implements CatalogRepository {
  constructor(private readonly dao: CatalogDao) {}

  categories(): ProductCategory[] {
    return this.dao.categories();
  }

  subcategories(): ProductSubcategory[] {
    return this.dao.subcategories().map((row) => ({
      code: row.code,
      categoryCode: row.category_code,
      label: row.label,
    }));
  }
}
