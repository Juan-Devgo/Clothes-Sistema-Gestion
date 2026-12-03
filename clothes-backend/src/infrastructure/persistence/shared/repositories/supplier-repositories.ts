import { Supplier, type SupplierOption, type SupplierView } from '@/domain/supplier/supplier';
import type { SupplierRepository } from '@/domain/supplier/supplier-repository';
import { Order } from '@/domain/supply/order';
import { Supply, type SupplyView } from '@/domain/supply/supply';
import type { OrderRepository } from '@/domain/supply/supply-repository';
import type {
  OrderDaoPort,
  OrderRow,
  SupplierDaoPort,
  SupplierRow,
  SupplierViewRow,
  SupplyDaoPort,
  SupplyRow,
  SupplyViewRow,
} from '../dao-ports/supplier';
import type { StatementRunner } from '../statement-runner';
import { DaoCrudRepository } from './crud-repository';

/** Filas ↔ entidades de proveedores, insumos y pedidos */

function supplierToRow(supplier: Supplier): SupplierRow {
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

function supplierSnapshot(row: SupplierRow) {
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

function supplierView(row: SupplierViewRow): SupplierView {
  return {
    ...supplierSnapshot(row),
    location:
      row.location_id === null
        ? null
        : { id: row.location_id, name: row.location_name ?? '', label: row.location_label ?? '' },
    ordersCount: row.orders_count,
  };
}

function supplyToRow(supply: Supply): SupplyRow {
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

function supplySnapshot(row: SupplyRow) {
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

function supplyView(row: SupplyViewRow): SupplyView {
  return {
    ...supplySnapshot(row),
    supplier: row.supplier_id === null ? null : { id: row.supplier_id, name: row.supplier_name ?? '' },
    ordersCount: row.orders_count,
  };
}

function orderToRow(order: Order): OrderRow {
  const s = order.toSnapshot();
  return { id: s.id, supply_id: s.supplyId, quantity: s.quantity, created_at: s.createdAt, updated_at: s.updatedAt };
}

function orderFromRow(row: OrderRow): Order {
  return Order.restore({
    id: row.id,
    supplyId: row.supply_id,
    quantity: row.quantity,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export class DaoSupplierRepository
  extends DaoCrudRepository<Supplier, SupplierView, SupplierRow, SupplierViewRow, string, string>
  implements SupplierRepository
{
  constructor(
    private readonly suppliers: SupplierDaoPort,
    db: StatementRunner,
  ) {
    super(suppliers, { toRow: supplierToRow, toEntity: (row) => Supplier.restore(supplierSnapshot(row)), toView: supplierView }, db);
  }

  options(): Promise<SupplierOption[]> {
    return this.db.run(() => this.suppliers.options());
  }
}

export class DaoSupplyRepository extends DaoCrudRepository<Supply, SupplyView, SupplyRow, SupplyViewRow, string, string> {
  constructor(dao: SupplyDaoPort, db: StatementRunner) {
    super(dao, { toRow: supplyToRow, toEntity: (row) => Supply.restore(supplySnapshot(row)), toView: supplyView }, db);
  }
}

export class DaoOrderRepository implements OrderRepository {
  constructor(
    private readonly dao: OrderDaoPort,
    private readonly db: StatementRunner,
  ) {}

  save(order: Order): Promise<void> {
    const row = orderToRow(order);
    return this.db.run(() => this.dao.table.upsert(row));
  }

  findById(id: string): Promise<Order | null> {
    return this.db.run(async () => {
      const row = await this.dao.table.findById(id);
      return row ? orderFromRow(row) : null;
    });
  }

  listBySupply(supplyId: string): Promise<Order[]> {
    return this.db.run(async () => (await this.dao.findBySupply(supplyId)).map(orderFromRow));
  }

  delete(id: string): Promise<boolean> {
    return this.db.run(async () => (await this.dao.table.deleteById(id)) > 0);
  }
}
