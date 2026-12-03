import type { AccountRepository, NewAccount } from '@/domain/account/account-repository';
import { Customer, type CustomerView } from '@/domain/customer/customer';
import type { CustomerRepository } from '@/domain/customer/customer-repository';
import { Event, type EventView } from '@/domain/event/event';
import type { EventRepository } from '@/domain/event/event-repository';
import { toDayKey } from '@/domain/shared/dates';
import type { Clock } from '@/domain/shared/ports';
import type {
  AccountDaoPort,
  CustomerDaoPort,
  CustomerRow,
  CustomerViewRow,
  EventDaoPort,
  EventRow,
  EventViewRow,
} from '../dao-ports/customer';
import type { StatementRunner } from '../statement-runner';
import { DaoCrudRepository } from './crud-repository';

/** Filas ↔ entidades de clientes, cuentas y eventos */

function customerToRow(customer: Customer): CustomerRow {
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

function customerSnapshot(row: CustomerRow) {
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

function customerView(row: CustomerViewRow): CustomerView {
  return {
    ...customerSnapshot(row),
    account: row.account_id === null || row.account_state === null ? null : { id: row.account_id, state: row.account_state },
  };
}

function eventToRow(event: Event): EventRow {
  const s = event.toSnapshot();
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    valid_from: s.validFrom,
    valid_to: s.validTo,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

function eventSnapshot(row: EventRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function eventView(row: EventViewRow): EventView {
  return { ...eventSnapshot(row), customersCount: row.customers_count, productsCount: row.products_count };
}

/** El orden por cumpleaños se calcula desde hoy en Bogotá */
export class DaoCustomerRepository
  extends DaoCrudRepository<Customer, CustomerView, CustomerRow, CustomerViewRow, string, string>
  implements CustomerRepository
{
  constructor(dao: CustomerDaoPort, clock: Clock, db: StatementRunner) {
    super(dao, { toRow: customerToRow, toEntity: (row) => Customer.restore(customerSnapshot(row)), toView: customerView }, db, () => ({
      todayMd: toDayKey(clock.now()).slice(5),
    }));
  }
}

export class DaoAccountRepository implements AccountRepository {
  constructor(
    private readonly dao: AccountDaoPort,
    private readonly db: StatementRunner,
  ) {}

  open(account: NewAccount): Promise<void> {
    return this.db.run(() =>
      this.dao.insert({ id: account.id, customer_id: account.customerId, created_at: account.createdAt }),
    );
  }
}

export class DaoEventRepository
  extends DaoCrudRepository<Event, EventView, EventRow, EventViewRow, string, string>
  implements EventRepository
{
  constructor(
    private readonly events: EventDaoPort,
    db: StatementRunner,
  ) {
    super(events, { toRow: eventToRow, toEntity: (row) => Event.restore(eventSnapshot(row)), toView: eventView }, db);
  }

  linkCustomer(customerId: string, eventIds: readonly string[]): Promise<number> {
    return this.db.run(() => this.events.linkCustomer(customerId, eventIds));
  }

  unlinkCustomer(customerId: string, eventId: string): Promise<boolean> {
    return this.db.run(async () => (await this.events.unlinkCustomer(customerId, eventId)) > 0);
  }

  findByCustomer(customerId: string): Promise<EventView[]> {
    return this.db.run(async () => (await this.events.findByCustomer(customerId)).map(eventView));
  }
}
