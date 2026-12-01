import { Order } from '@/domain/supply/order';
import type { OrderRepository } from '@/domain/supply/supply-repository';
import type { OrderDao, OrderRow } from '../dao/order-dao';
import { translateConstraintViolation } from '../sqlite-errors';

function toRow(order: Order): OrderRow {
  const s = order.toSnapshot();
  return { id: s.id, supply_id: s.supplyId, quantity: s.quantity, created_at: s.createdAt, updated_at: s.updatedAt };
}

function toEntity(row: OrderRow): Order {
  return Order.restore({
    id: row.id,
    supplyId: row.supply_id,
    quantity: row.quantity,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export class SqliteOrderRepository implements OrderRepository {
  constructor(private readonly dao: OrderDao) {}

  save(order: Order): void {
    const row = toRow(order);
    translateConstraintViolation(() => this.dao.table.upsert(row));
  }

  findById(id: string): Order | null {
    const row = this.dao.table.findById(id);
    return row ? toEntity(row) : null;
  }

  listBySupply(supplyId: string): Order[] {
    return this.dao.findBySupply(supplyId).map(toEntity);
  }

  delete(id: string): boolean {
    return this.dao.table.deleteById(id) > 0;
  }
}
