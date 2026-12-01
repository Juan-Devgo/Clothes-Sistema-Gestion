import type { Database } from 'bun:sqlite';
import type { SUPPLIER_LIST } from '@/domain/supplier/supplier';
import { Table } from './table';
import { View } from './view';

/** Fila de `suppliers`, tal cual está en la base */
export interface SupplierRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  offered_products: string;
  location_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplierViewRow extends SupplierRow {
  location_name: string | null;
  location_label: string | null;
  orders_count: number;
}

type Search = (typeof SUPPLIER_LIST.searchable)[number];
type Sort = (typeof SUPPLIER_LIST.sortable)[number];

const COLUMNS = [
  'id',
  'name',
  'phone',
  'email',
  'offered_products',
  'location_id',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof SupplierRow)[];

// El conteo de pedidos se calcula: son los de todos los insumos del proveedor
const VIEW_SQL = `
  SELECT ${COLUMNS.map((column) => `s.${column}`).join(', ')},
         l.name AS location_name,
         l.label AS location_label,
         (SELECT COUNT(*) FROM orders o JOIN supplies su ON su.id = o.supply_id
           WHERE su.supplier_id = s.id) AS orders_count
    FROM suppliers s
    LEFT JOIN locations l ON l.id = s.location_id`;

/** Acceso a `suppliers`. Solo SQL. */
export class SupplierDao {
  readonly table: Table<SupplierRow>;
  readonly view: View<SupplierViewRow, Search, Sort>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'suppliers', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: VIEW_SQL,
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
