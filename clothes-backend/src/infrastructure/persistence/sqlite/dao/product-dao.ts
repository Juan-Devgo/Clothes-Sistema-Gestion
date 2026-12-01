import type { Database } from 'bun:sqlite';
import type { ProductState } from '@/domain/catalog/states';
import type { PRODUCT_LIST } from '@/domain/product/product';
import type { CurrencyCode } from '@/domain/shared/money';
import { Table } from './table';
import { View } from './view';

export interface ProductRow {
  id: string;
  name: string;
  description: string;
  price_minor: number;
  currency: CurrencyCode;
  stock: number;
  state: ProductState;
  category_code: string | null;
  subcategory_code: string | null;
  photo_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductViewRow extends ProductRow {
  category_label: string | null;
  subcategory_label: string | null;
  promos_count: number;
}

type Search = (typeof PRODUCT_LIST.searchable)[number];
type Sort = (typeof PRODUCT_LIST.sortable)[number];

const COLUMNS = [
  'id',
  'name',
  'description',
  'price_minor',
  'currency',
  'stock',
  'state',
  'category_code',
  'subcategory_code',
  'photo_key',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof ProductRow)[];

const VIEW_SQL = `
  SELECT ${COLUMNS.map((column) => `p.${column}`).join(', ')},
         c.label AS category_label,
         s.label AS subcategory_label,
         (SELECT COUNT(*) FROM product_promos pp WHERE pp.product_id = p.id) AS promos_count
    FROM products p
    LEFT JOIN product_categories c ON c.code = p.category_code
    LEFT JOIN product_subcategories s ON s.code = p.subcategory_code`;

/** Acceso a `products`. Solo SQL. */
export class ProductDao {
  readonly table: Table<ProductRow>;
  readonly view: View<ProductViewRow, Search, Sort>;

  constructor(db: Database) {
    this.table = new Table(db, 'products', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: VIEW_SQL,
      search: { name: 'name', category: 'category_label', subcategory: 'subcategory_label' },
      sort: {
        name: 'name COLLATE NOCASE',
        priceMinor: 'price_minor',
        stock: 'stock',
        state: 'state',
        createdAt: 'created_at',
      },
      defaultOrder: 'name COLLATE NOCASE',
    });
  }
}
