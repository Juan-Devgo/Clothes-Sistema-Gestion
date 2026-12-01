import type { Database } from 'bun:sqlite';
import { Table } from './table';

export interface OrderRow {
  id: string;
  supply_id: string;
  quantity: number;
  created_at: string;
  updated_at: string;
}

const COLUMNS = ['id', 'supply_id', 'quantity', 'created_at', 'updated_at'] as const satisfies readonly (keyof OrderRow)[];

/** Acceso a `orders`. Solo SQL. */
export class OrderDao {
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
