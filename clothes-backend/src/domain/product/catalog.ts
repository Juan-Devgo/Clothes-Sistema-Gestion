/** Categorías y subcategorías de productos: datos de referencia sembrados en la base */
export interface ProductCategory {
  code: string;
  label: string;
  description: string;
}

export interface ProductSubcategory {
  code: string;
  categoryCode: string;
  label: string;
}

export interface CatalogRepository {
  /** Por etiqueta */
  categories(): Promise<ProductCategory[]>;
  /** Por categoría y etiqueta */
  subcategories(): Promise<ProductSubcategory[]>;
}
