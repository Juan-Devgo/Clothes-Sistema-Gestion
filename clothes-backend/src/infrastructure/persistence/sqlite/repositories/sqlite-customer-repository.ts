import { Customer, type CustomerView } from '@/domain/customer/customer';
import type { CustomerRepository } from '@/domain/customer/customer-repository';
import { toDayKey } from '@/domain/shared/dates';
import type { Clock } from '@/domain/shared/ports';
import type { CustomerDao, CustomerRow, CustomerViewRow } from '../dao/customer-dao';
import { SqliteCrudRepository } from './sqlite-crud-repository';

function toRow(customer: Customer): CustomerRow {
  const s = customer.toSnapshot();
  return {
    id: s.id,
    first_name: s.firstName,
    last_name: s.lastName,
    phone: s.phone,
    email: s.email,
    birthdate: s.birthdate,
    tastes: s.tastes,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

function toSnapshot(row: CustomerRow) {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    email: row.email,
    birthdate: row.birthdate,
    tastes: row.tastes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toView(row: CustomerViewRow): CustomerView {
  return {
    ...toSnapshot(row),
    account: row.account_id === null || row.account_state === null ? null : { id: row.account_id, state: row.account_state },
  };
}

/** El orden por cumpleaños se calcula desde hoy en Bogotá */
export class SqliteCustomerRepository
  extends SqliteCrudRepository<Customer, CustomerView, CustomerRow, CustomerViewRow, string, string>
  implements CustomerRepository
{
  constructor(dao: CustomerDao, clock: Clock) {
    super(dao, { toRow, toEntity: (row) => Customer.restore(toSnapshot(row)), toView }, () => ({
      todayMd: toDayKey(clock.now()).slice(5),
    }));
  }
}
