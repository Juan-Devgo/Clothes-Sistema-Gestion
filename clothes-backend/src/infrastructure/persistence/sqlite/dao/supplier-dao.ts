import type { Database } from 'bun:sqlite';
import {
  SUPPLIER_COLUMNS as COLUMNS,
  type SupplierDaoPort,
  type SupplierRow,
  type SupplierSearch as Search,
  type SupplierSort as Sort,
  type SupplierViewRow,
} from '../../shared/dao-ports/supplier';
import { Table } from './table';
import { View } from './view';
import { SUPPLIER_VIEW_SQL } from '../../shared/views';

/** Acceso a `suppliers`. Solo SQL. */
export class SupplierDao implements SupplierDaoPort {
  readonly table: Table<SupplierRow>;
  readonly view: View<SupplierViewRow, Search, Sort>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'suppliers', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: SUPPLIER_VIEW_SQL,
      search: { name: 'name', offeredProducts: 'offered_products', location: 'location_label' },
      sort: {
        name: 'name COLLATE NOCASE',
        phone: 'phone',
        email: 'email',
        ordersCount: 'orders_count',
        createdAt: 'created_at',
      },
      defaultOrder: 'name COLLATE NOCASE',
    });
  }

  options(): { id: string; name: string }[] {
    return this.db
      .query<{ id: string; name: string }, []>('SELECT id, name FROM suppliers ORDER BY name COLLATE NOCASE, id')
      .all();
  }
}
