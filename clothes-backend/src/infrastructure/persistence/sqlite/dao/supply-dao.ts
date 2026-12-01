import type { Database } from 'bun:sqlite';
import type { SupplyState } from '@/domain/catalog/states';
import type { SUPPLY_LIST } from '@/domain/supply/supply';
import { Table } from './table';
import { View } from './view';

export interface SupplyRow {
  id: string;
  name: string;
  stock: number;
  state: SupplyState;
  supplier_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplyViewRow extends SupplyRow {
  supplier_name: string | null;
  orders_count: number;
}

type Search = (typeof SUPPLY_LIST.searchable)[number];
type Sort = (typeof SUPPLY_LIST.sortable)[number];

const COLUMNS = [
  'id',
  'name',
  'stock',
  'state',
  'supplier_id',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof SupplyRow)[];

const VIEW_SQL = `
  SELECT ${COLUMNS.map((column) => `su.${column}`).join(', ')},
         sp.name AS supplier_name,
         (SELECT COUNT(*) FROM orders o WHERE o.supply_id = su.id) AS orders_count
    FROM supplies su
    LEFT JOIN suppliers sp ON sp.id = su.supplier_id`;

/** Acceso a `supplies`. Solo SQL. */
export class SupplyDao {
  readonly table: Table<SupplyRow>;
  readonly view: View<SupplyViewRow, Search, Sort>;

  constructor(db: Database) {
    this.table = new Table(db, 'supplies', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: VIEW_SQL,
      search: { name: 'name', supplier: 'supplier_name' },
      sort: {
        name: 'name COLLATE NOCASE',
        stock: 'stock',
        state: 'state',
        ordersCount: 'orders_count',
        createdAt: 'created_at',
      },
      defaultOrder: 'name COLLATE NOCASE',
    });
  }
}
