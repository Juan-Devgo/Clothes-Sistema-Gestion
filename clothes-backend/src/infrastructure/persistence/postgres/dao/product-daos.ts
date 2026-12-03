import {
  PRODUCT_COLUMNS,
  PROMO_COLUMNS,
  type CatalogDaoPort,
  type CategoryRow,
  type ProductDaoPort,
  type ProductPromoRow,
  type ProductRow,
  type ProductSearch,
  type ProductSort,
  type ProductViewRow,
  type PromoDaoPort,
  type PromoRow,
  type PromoSearch,
  type PromoSort,
  type PromoViewRow,
  type SubcategoryRow,
} from '../../shared/dao-ports/product';
import { idList } from '../../shared/dao-ports/table';
import { PRODUCT_VIEW_SQL } from '../../shared/views';
import type { PostgresDatabase } from '../postgres-database';
import { ID_LIST, Table } from './table';
import { nocase, View } from './view';

/** Acceso a `product_categories` y `product_subcategories`. Solo SQL. */
export class CatalogDao implements CatalogDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  categories(): Promise<CategoryRow[]> {
    return this.db.all<CategoryRow>(`SELECT code, label, description FROM product_categories ORDER BY ${nocase('label')}`);
  }

  subcategories(): Promise<SubcategoryRow[]> {
    return this.db.all<SubcategoryRow>(
      `SELECT s.code, s.category_code, s.label
         FROM product_subcategories s
         JOIN product_categories c ON c.code = s.category_code
        ORDER BY ${nocase('c.label')}, ${nocase('s.label')}`,
    );
  }
}

/** Acceso a `products`. Solo SQL. */
export class ProductDao implements ProductDaoPort {
  readonly table: Table<ProductRow>;
  readonly view: View<ProductViewRow, ProductSearch, ProductSort>;

  constructor(db: PostgresDatabase) {
    this.table = new Table(db, 'products', PRODUCT_COLUMNS, nocase('name'));
    this.view = new View(db, {
      sql: PRODUCT_VIEW_SQL,
      search: { name: 'name', category: 'category_label', subcategory: 'subcategory_label' },
      sort: {
        name: 'lower(name)',
        priceMinor: 'price_minor',
        stock: 'stock',
        state: 'state',
        createdAt: 'created_at',
      },
      defaultOrder: nocase('name'),
    });
  }
}

const PROMO_FIELDS = PROMO_COLUMNS.map((column) => `p.${column}`).join(', ');

// Los ids de los productos como texto JSON, igual que `json_group_array` en SQLite
const PROMO_VIEW_SQL = `
  SELECT ${PROMO_FIELDS},
         (SELECT CAST(COALESCE(json_agg(pp.product_id ORDER BY pp.product_id), '[]') AS text)
            FROM product_promos pp WHERE pp.promo_id = p.id) AS product_ids,
         (SELECT COUNT(*) FROM product_promos pp WHERE pp.promo_id = p.id) AS products_count
    FROM promos p`;

/** Acceso a `promos` y a sus productos (`product_promos`). Solo SQL. */
export class PromoDao implements PromoDaoPort {
  readonly table: Table<PromoRow>;
  readonly view: View<PromoViewRow, PromoSearch, PromoSort>;

  constructor(private readonly db: PostgresDatabase) {
    this.table = new Table(db, 'promos', PROMO_COLUMNS, nocase('name'));
    this.view = new View(db, {
      sql: PROMO_VIEW_SQL,
      search: { name: 'name', description: 'description' },
      sort: {
        name: 'lower(name)',
        discountValue: 'discount_value',
        validFrom: 'valid_from',
        validTo: 'valid_to',
        createdAt: 'created_at',
      },
      defaultOrder: nocase('name'),
    });
  }

  /** La fila y sus productos, juntos: si un producto no existe no queda nada a medias */
  save(row: PromoRow, productIds: readonly string[]): Promise<void> {
    return this.db.transaction(async () => {
      await this.table.upsert(row);
      await this.db.run('DELETE FROM product_promos WHERE promo_id = :id', { id: row.id });
      await this.db.run(
        `INSERT INTO product_promos (product_id, promo_id)
         SELECT product_id, CAST(:id AS text) FROM (${ID_LIST}) AS ids (product_id)`,
        { id: row.id, ids: idList(productIds) },
      );
    });
  }

  async productIds(promoId: string): Promise<string[]> {
    const rows = await this.db.all<{ product_id: string }>(
      'SELECT product_id FROM product_promos WHERE promo_id = :promoId ORDER BY product_id',
      { promoId },
    );
    return rows.map((row) => row.product_id);
  }

  /** Promociones de todos los productos, o solo de `productIds` */
  byProduct(productIds?: readonly string[]): Promise<ProductPromoRow[]> {
    const select = `SELECT pp.product_id, ${PROMO_FIELDS} FROM product_promos pp JOIN promos p ON p.id = pp.promo_id`;
    const order = 'ORDER BY pp.product_id, p.created_at, p.id';
    if (productIds === undefined) return this.db.all<ProductPromoRow>(`${select} ${order}`);
    return this.db.all<ProductPromoRow>(`${select} WHERE pp.product_id IN (${ID_LIST}) ${order}`, {
      ids: idList(productIds),
    });
  }
}
