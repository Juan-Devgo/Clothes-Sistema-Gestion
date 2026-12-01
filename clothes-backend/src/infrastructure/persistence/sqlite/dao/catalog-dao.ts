import type { Database } from 'bun:sqlite';

export interface CategoryRow {
  code: string;
  label: string;
  description: string;
}

export interface SubcategoryRow {
  code: string;
  category_code: string;
  label: string;
}

/** Acceso a `product_categories` y `product_subcategories`. Solo SQL. */
export class CatalogDao {
  constructor(private readonly db: Database) {}

  categories(): CategoryRow[] {
    return this.db
      .query<CategoryRow, []>('SELECT code, label, description FROM product_categories ORDER BY label COLLATE NOCASE')
      .all();
  }

  subcategories(): SubcategoryRow[] {
    return this.db
      .query<SubcategoryRow, []>(
        `SELECT s.code, s.category_code, s.label
           FROM product_subcategories s
           JOIN product_categories c ON c.code = s.category_code
          ORDER BY c.label COLLATE NOCASE, s.label COLLATE NOCASE`,
      )
      .all();
  }
}
