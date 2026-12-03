import {
  ORDER_COLUMNS,
  SUPPLIER_COLUMNS,
  SUPPLY_COLUMNS,
  type OrderDaoPort,
  type OrderRow,
  type SupplierDaoPort,
  type SupplierRow,
  type SupplierSearch,
  type SupplierSort,
  type SupplierViewRow,
  type SupplyDaoPort,
  type SupplyRow,
  type SupplySearch,
  type SupplySort,
  type SupplyViewRow,
} from '../../shared/dao-ports/supplier';
import { SUPPLIER_VIEW_SQL, SUPPLY_VIEW_SQL } from '../../shared/views';
import type { PostgresDatabase } from '../postgres-database';
import { Table } from './table';
import { nocase, View } from './view';

/** Acceso a `suppliers`. Solo SQL. */
export class SupplierDao implements SupplierDaoPort {
  readonly table: Table<SupplierRow>;
  readonly view: View<SupplierViewRow, SupplierSearch, SupplierSort>;

  constructor(private readonly db: PostgresDatabase) {
    this.table = new Table(db, 'suppliers', SUPPLIER_COLUMNS, nocase('name'));
    this.view = new View(db, {
      sql: SUPPLIER_VIEW_SQL,
      search: { name: 'name', offeredProducts: 'offered_products', location: 'location_label' },
      sort: {
        name: 'lower(name)',
        phone: 'phone',
        email: 'email',
        ordersCount: 'orders_count',
        createdAt: 'created_at',
      },
      defaultOrder: nocase('name'),
    });
  }

  options(): Promise<{ id: string; name: string }[]> {
    return this.db.all(`SELECT id, name FROM suppliers ORDER BY ${nocase('name')}, id`);
  }
}

/** Acceso a `supplies`. Solo SQL. */
export class SupplyDao implements SupplyDaoPort {
  readonly table: Table<SupplyRow>;
  readonly view: View<SupplyViewRow, SupplySearch, SupplySort>;

  constructor(db: PostgresDatabase) {
    this.table = new Table(db, 'supplies', SUPPLY_COLUMNS, nocase('name'));
    this.view = new View(db, {
      sql: SUPPLY_VIEW_SQL,
      search: { name: 'name', supplier: 'supplier_name' },
      sort: {
        name: 'lower(name)',
        stock: 'stock',
        state: 'state',
        ordersCount: 'orders_count',
        createdAt: 'created_at',
      },
      defaultOrder: nocase('name'),
    });
  }
}

/** Acceso a `orders`. Solo SQL. */
export class OrderDao implements OrderDaoPort {
  readonly table: Table<OrderRow>;

  constructor(private readonly db: PostgresDatabase) {
    this.table = new Table(db, 'orders', ORDER_COLUMNS, 'created_at DESC');
  }

  findBySupply(supplyId: string): Promise<OrderRow[]> {
    return this.db.all<OrderRow>(
      `SELECT ${ORDER_COLUMNS.join(', ')} FROM orders WHERE supply_id = :supplyId ORDER BY created_at DESC, id DESC`,
      { supplyId },
    );
  }
}
