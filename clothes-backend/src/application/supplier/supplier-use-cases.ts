import { NotFoundError } from '@/domain/shared/errors';
import { Supplier, type SupplierOption, type UpdateSupplierInput } from '@/domain/supplier/supplier';
import type { SupplierRepository } from '@/domain/supplier/supplier-repository';
import { crudUseCases, type UseCaseDeps } from '../shared/crud';
import { saveErrors } from '../shared/errors';

export class ListSupplierOptions {
  constructor(private readonly suppliers: SupplierRepository) {}

  execute(): Promise<SupplierOption[]> {
    return this.suppliers.options();
  }
}

/** Borrar un proveedor deja sus insumos sin proveedor (`ON DELETE SET NULL`) */
export function buildSupplierUseCases(suppliers: SupplierRepository, deps: UseCaseDeps) {
  return {
    ...crudUseCases(
      {
        repository: suppliers,
        create: Supplier.create,
        update: (supplier: Supplier, changes: UpdateSupplierInput, now: Date) => supplier.update(changes, now),
        notFound: () => new NotFoundError('El proveedor no existe.'),
        saveErrors: saveErrors({
          duplicate: 'Ya existe un proveedor con esos datos.',
          reference: { locationId: 'La ubicación no existe.' },
        }),
      },
      deps,
    ),
    options: new ListSupplierOptions(suppliers),
  };
}
