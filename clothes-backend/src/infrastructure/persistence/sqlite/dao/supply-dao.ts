import type { Database } from 'bun:sqlite';
import {
  SUPPLY_COLUMNS as COLUMNS,
  type SupplyDaoPort,
  type SupplyRow,
  type SupplySearch as Search,
  type SupplySort as Sort,
  type SupplyViewRow,
} from '../../shared/dao-ports/supplier';
import { Table } from './table';
import { View } from './view';
import { SUPPLY_VIEW_SQL } from '../../shared/views';

/** Acceso a `supplies`. Solo SQL. */
export class SupplyDao implements SupplyDaoPort {
  readonly table: Table<SupplyRow>;
  readonly view: View<SupplyViewRow, Search, Sort>;

  constructor(db: Database) {
    this.table = new Table(db, 'supplies', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: SUPPLY_VIEW_SQL,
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
