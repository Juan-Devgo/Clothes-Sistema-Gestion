import { Supplier, type SupplierOption, type SupplierView } from '@/domain/supplier/supplier';
import type { SupplierRepository } from '@/domain/supplier/supplier-repository';
import type { SupplierDao, SupplierRow, SupplierViewRow } from '../dao/supplier-dao';
import { SqliteCrudRepository } from './sqlite-crud-repository';

function toRow(supplier: Supplier): SupplierRow {
  const s = supplier.toSnapshot();
  return {
    id: s.id,
    name: s.name,
    phone: s.phone,
    email: s.email,
    offered_products: s.offeredProducts,
    location_id: s.locationId,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

function toSnapshot(row: SupplierRow) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    offeredProducts: row.offered_products,
    locationId: row.location_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toView(row: SupplierViewRow): SupplierView {
  return {
    ...toSnapshot(row),
    location:
      row.location_id === null
        ? null
        : { id: row.location_id, name: row.location_name ?? '', label: row.location_label ?? '' },
    ordersCount: row.orders_count,
  };
}

export class SqliteSupplierRepository
  extends SqliteCrudRepository<Supplier, SupplierView, SupplierRow, SupplierViewRow, string, string>
  implements SupplierRepository
{
  constructor(private readonly suppliers: SupplierDao) {
    super(suppliers, { toRow, toEntity: (row) => Supplier.restore(toSnapshot(row)), toView });
  }

  options(): SupplierOption[] {
    return this.suppliers.options();
  }
}
