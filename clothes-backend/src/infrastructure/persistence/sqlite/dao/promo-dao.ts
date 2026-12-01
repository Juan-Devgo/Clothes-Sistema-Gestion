import type { Database } from 'bun:sqlite';
import type { DiscountType } from '@/domain/pricing/pricing';
import type { PROMO_LIST } from '@/domain/promo/promo';
import { ID_LIST, idList, Table } from './table';
import { View } from './view';

export interface PromoRow {
  id: string;
  name: string;
  description: string;
  discount_type: DiscountType;
  discount_value: number;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface PromoViewRow extends PromoRow {
  /** JSON: ids de los productos, ordenados */
  product_ids: string;
  products_count: number;
}

/** Promoción de un producto, para calcular su precio */
export interface ProductPromoRow extends PromoRow {
  product_id: string;
}

type Search = (typeof PROMO_LIST.searchable)[number];
type Sort = (typeof PROMO_LIST.sortable)[number];

const COLUMNS = [
  'id',
  'name',
  'description',
  'discount_type',
  'discount_value',
  'valid_from',
  'valid_to',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof PromoRow)[];

const PROMO_COLUMNS = COLUMNS.map((column) => `p.${column}`).join(', ');

const VIEW_SQL = `
  SELECT ${PROMO_COLUMNS},
         (SELECT json_group_array(product_id)
            FROM (SELECT product_id FROM product_promos WHERE promo_id = p.id ORDER BY product_id)) AS product_ids,
         (SELECT COUNT(*) FROM product_promos pp WHERE pp.promo_id = p.id) AS products_count
    FROM promos p`;

/** Acceso a `promos` y a sus productos (`product_promos`). Solo SQL. */
export class PromoDao {
  readonly table: Table<PromoRow>;
  readonly view: View<PromoViewRow, Search, Sort>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'promos', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: VIEW_SQL,
      search: { name: 'name', description: 'description' },
      sort: {
        name: 'name COLLATE NOCASE',
        discountValue: 'discount_value',
        validFrom: 'valid_from',
        validTo: 'valid_to',
        createdAt: 'created_at',
      },
      defaultOrder: 'name COLLATE NOCASE',
    });
  }

  /** La fila y sus productos, juntos: si un producto no existe no queda nada a medias */
  save(row: PromoRow, productIds: readonly string[]): void {
    this.db.transaction(() => {
      this.table.upsert(row);
      this.db.query('DELETE FROM product_promos WHERE promo_id = $id').run({ id: row.id });
      this.db
        .query(`INSERT INTO product_promos (product_id, promo_id) SELECT value, $id FROM json_each($ids)`)
        .run({ id: row.id, ids: idList(productIds) });
    })();
  }

  productIds(promoId: string): string[] {
    return this.db
      .query<{ product_id: string }, { promoId: string }>(
        'SELECT product_id FROM product_promos WHERE promo_id = $promoId ORDER BY product_id',
      )
      .all({ promoId })
      .map((row) => row.product_id);
  }

  /** Promociones de todos los productos, o solo de `productIds` */
  byProduct(productIds?: readonly string[]): ProductPromoRow[] {
    const select = `SELECT pp.product_id, ${PROMO_COLUMNS} FROM product_promos pp JOIN promos p ON p.id = pp.promo_id`;
    const order = 'ORDER BY pp.product_id, p.created_at, p.id';
    if (productIds === undefined) return this.db.query<ProductPromoRow, []>(`${select} ${order}`).all();
    return this.db
      .query<ProductPromoRow, { ids: string }>(`${select} WHERE pp.product_id IN (${ID_LIST}) ${order}`)
      .all({ ids: idList(productIds) });
  }
}
