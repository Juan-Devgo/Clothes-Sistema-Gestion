import type { Database } from 'bun:sqlite';
import {
  PRODUCT_COLUMNS as COLUMNS,
  type ProductDaoPort,
  type ProductRow,
  type ProductSearch as Search,
  type ProductSort as Sort,
  type ProductViewRow,
} from '../../shared/dao-ports/product';
import { Table } from './table';
import { View } from './view';
import { PRODUCT_VIEW_SQL } from '../../shared/views';

/** Acceso a `products`. Solo SQL. */
export class ProductDao implements ProductDaoPort {
  readonly table: Table<ProductRow>;
  readonly view: View<ProductViewRow, Search, Sort>;

  constructor(db: Database) {
    this.table = new Table(db, 'products', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: PRODUCT_VIEW_SQL,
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
