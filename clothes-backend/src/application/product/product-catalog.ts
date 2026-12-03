import type { CatalogRepository, ProductCategory, ProductSubcategory } from '@/domain/product/catalog';
import type { Product } from '@/domain/product/product';
import { ValidationError, type FieldErrors } from '@/domain/shared/errors';

/**
 * Categorías y subcategorías. Son datos sembrados que no cambian mientras la
 * API corre, así que se leen una sola vez.
 */
export class ProductCatalog {
  private cached: { categories: ProductCategory[]; subcategories: ProductSubcategory[] } | null = null;

  constructor(private readonly repository: CatalogRepository) {}

  private async load() {
    this.cached ??= { categories: await this.repository.categories(), subcategories: await this.repository.subcategories() };
    return this.cached;
  }

  async categories(): Promise<ProductCategory[]> {
    return (await this.load()).categories;
  }

  async subcategories(): Promise<ProductSubcategory[]> {
    return (await this.load()).subcategories;
  }

  /** La categoría debe existir y la subcategoría, existir y ser de esa categoría */
  async check(product: Product): Promise<Product> {
    const { categoryCode, subcategoryCode } = product.toSnapshot();
    const { categories, subcategories } = await this.load();
    const errors: FieldErrors = {};

    if (categoryCode !== null && !categories.some((category) => category.code === categoryCode)) {
      errors.categoryCode = ['La categoría no existe.'];
    }
    if (subcategoryCode !== null) {
      const subcategory = subcategories.find((candidate) => candidate.code === subcategoryCode);
      if (!subcategory) errors.subcategoryCode = ['La subcategoría no existe.'];
      else if (!errors.categoryCode && subcategory.categoryCode !== categoryCode) {
        errors.subcategoryCode = ['La subcategoría no pertenece a la categoría.'];
      }
    }

    if (Object.keys(errors).length > 0) throw new ValidationError(errors);
    return product;
  }
}
