import type { Database } from 'bun:sqlite';
import { ORDER_COLUMNS as COLUMNS, type OrderDaoPort, type OrderRow } from '../../shared/dao-ports/supplier';
import { Table } from './table';

/** Acceso a `orders`. Solo SQL. */
export class OrderDao implements OrderDaoPort {
  readonly table: Table<OrderRow>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'orders', COLUMNS, 'created_at DESC');
  }

  findBySupply(supplyId: string): OrderRow[] {
    return this.db
      .query<OrderRow, { supplyId: string }>(
        `SELECT ${COLUMNS.join(', ')} FROM orders WHERE supply_id = $supplyId ORDER BY created_at DESC, id DESC`,
      )
      .all({ supplyId });
  }
}
