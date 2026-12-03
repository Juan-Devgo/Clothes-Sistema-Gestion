import type { ListQueryOf } from '@/domain/shared/list-query';
import type { CrudRepository } from '@/domain/shared/repository';
import type { Supplier, SUPPLIER_LIST, SupplierOption, SupplierView } from './supplier';

export interface SupplierRepository
  extends CrudRepository<Supplier, SupplierView, ListQueryOf<typeof SUPPLIER_LIST>> {
  /** Todos, solo id y nombre, por nombre: para los selectores */
  options(): Promise<SupplierOption[]>;
}
