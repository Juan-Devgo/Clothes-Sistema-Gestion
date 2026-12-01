import type { AccountRepository } from '@/domain/account/account-repository';
import { Customer, type UpdateCustomerInput } from '@/domain/customer/customer';
import type { CustomerRepository } from '@/domain/customer/customer-repository';
import { NotFoundError } from '@/domain/shared/errors';
import { bulkUseCases } from '../shared/bulk';
import { crudUseCases, type UseCaseDeps } from '../shared/crud';
import { deleteErrors, saveErrors } from '../shared/errors';

export const customerNotFound = () => new NotFoundError('Cliente no encontrado.');

/**
 * Cada cliente nace con su cuenta (libre), en la misma transacción. Borrarlo
 * borra la cuenta, pero no se puede si tiene ventas.
 */
export function buildCustomerUseCases(customers: CustomerRepository, accounts: AccountRepository, deps: UseCaseDeps) {
  const module = {
    repository: customers,
    create: Customer.create,
    update: (customer: Customer, changes: UpdateCustomerInput, now: Date) => customer.update(changes, now),
    notFound: customerNotFound,
    saveErrors: saveErrors({
      duplicate: 'Ya existe un cliente con ese correo electrónico o teléfono. Verifique los datos.',
    }),
    deleteErrors: deleteErrors('No se puede eliminar un cliente con ventas registradas.'),
    afterCreate: (customer: Customer, now: Date) =>
      accounts.open({ id: deps.ids.next(), customerId: customer.id, createdAt: now.toISOString() }),
  };

  return { ...crudUseCases(module, deps), ...bulkUseCases(module, deps) };
}
