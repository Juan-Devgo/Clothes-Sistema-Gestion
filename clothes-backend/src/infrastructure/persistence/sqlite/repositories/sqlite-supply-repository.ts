import { Supply, type SupplyView } from '@/domain/supply/supply';
import type { SupplyRepository } from '@/domain/supply/supply-repository';
import type { SupplyDao, SupplyRow, SupplyViewRow } from '../dao/supply-dao';
import { SqliteCrudRepository } from './sqlite-crud-repository';

function toRow(supply: Supply): SupplyRow {
  const s = supply.toSnapshot();
  return {
    id: s.id,
    name: s.name,
    stock: s.stock,
    state: s.state,
    supplier_id: s.supplierId,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

function toSnapshot(row: SupplyRow) {
  return {
    id: row.id,
    name: row.name,
    stock: row.stock,
    state: row.state,
    supplierId: row.supplier_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toView(row: SupplyViewRow): SupplyView {
  return {
    ...toSnapshot(row),
    supplier: row.supplier_id === null ? null : { id: row.supplier_id, name: row.supplier_name ?? '' },
    ordersCount: row.orders_count,
  };
}

export class SqliteSupplyRepository
  extends SqliteCrudRepository<Supply, SupplyView, SupplyRow, SupplyViewRow, string, string>
  implements SupplyRepository
{
  constructor(dao: SupplyDao) {
    super(dao, { toRow, toEntity: (row) => Supply.restore(toSnapshot(row)), toView });
  }
}
