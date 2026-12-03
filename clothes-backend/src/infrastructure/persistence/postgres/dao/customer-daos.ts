import {
  CUSTOMER_COLUMNS,
  EVENT_COLUMNS,
  type AccountDaoPort,
  type CustomerDaoPort,
  type CustomerRow,
  type CustomerSearch,
  type CustomerSort,
  type CustomerViewRow,
  type EventDaoPort,
  type EventRow,
  type EventSearch,
  type EventSort,
  type EventViewRow,
  type NewAccountRow,
} from '../../shared/dao-ports/customer';
import { idList } from '../../shared/dao-ports/table';
import { CUSTOMER_VIEW_SQL, EVENT_VIEW_SQL } from '../../shared/views';
import type { PostgresDatabase } from '../postgres-database';
import { ID_LIST, Table } from './table';
import { nocase, ordered, View, type Direction } from './view';

const BY_NAME = `${nocase('first_name')}, ${nocase('last_name')}`;

/**
 * Orden por el próximo cumpleaños: primero los que faltan este año (desde
 * `:todayMd`, el `MM-DD` de hoy), luego los del año siguiente. Los clientes sin
 * fecha van siempre al final. `DESC` invierte el recorrido.
 */
function byBirthday(dir: Direction): string {
  const monthDay = 'substr(birthdate, 6, 5)';
  return `birthdate IS NULL, ${ordered(`(${monthDay} < :todayMd)`, dir)}, ${ordered(monthDay, dir)}`;
}

/** Acceso a `customers`. Solo SQL. */
export class CustomerDao implements CustomerDaoPort {
  readonly table: Table<CustomerRow>;
  readonly view: View<CustomerViewRow, CustomerSearch, CustomerSort>;

  constructor(db: PostgresDatabase) {
    this.table = new Table(db, 'customers', CUSTOMER_COLUMNS, BY_NAME);
    this.view = new View(db, {
      sql: CUSTOMER_VIEW_SQL,
      search: { name: `first_name || ' ' || last_name`, phone: 'phone', email: 'email' },
      sort: {
        firstName: 'lower(first_name)',
        lastName: 'lower(last_name)',
        phone: 'phone',
        email: 'email',
        birthdate: byBirthday,
        createdAt: 'created_at',
      },
      defaultOrder: BY_NAME,
    });
  }
}

/** Acceso a `accounts`. Solo SQL. */
export class AccountDao implements AccountDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  /** Estado `FREE` y moneda `COP` salen de los valores por defecto de la tabla */
  async insert(row: NewAccountRow): Promise<void> {
    await this.db.run(
      `INSERT INTO accounts (id, customer_id, created_at, updated_at)
       VALUES (:id, :customer_id, :created_at, :created_at)`,
      { ...row },
    );
  }
}

/** Acceso a `events` y a sus vínculos con clientes. Solo SQL. */
export class EventDao implements EventDaoPort {
  readonly table: Table<EventRow>;
  readonly view: View<EventViewRow, EventSearch, EventSort>;

  constructor(private readonly db: PostgresDatabase) {
    this.table = new Table(db, 'events', EVENT_COLUMNS, nocase('name'));
    this.view = new View(db, {
      sql: EVENT_VIEW_SQL,
      search: { name: 'name', description: 'description' },
      sort: {
        name: 'lower(name)',
        validFrom: 'valid_from',
        validTo: 'valid_to',
        createdAt: 'created_at',
      },
      defaultOrder: nocase('name'),
    });
  }

  /** Devuelve cuántos vínculos nuevos se crearon; los repetidos se ignoran */
  linkCustomer(customerId: string, eventIds: readonly string[]): Promise<number> {
    return this.db.run(
      `INSERT INTO event_customers (event_id, customer_id)
       SELECT DISTINCT event_id, CAST(:customerId AS text) FROM (${ID_LIST}) AS ids (event_id)
       ON CONFLICT DO NOTHING`,
      { customerId, ids: idList(eventIds) },
    );
  }

  unlinkCustomer(customerId: string, eventId: string): Promise<number> {
    return this.db.run('DELETE FROM event_customers WHERE customer_id = :customerId AND event_id = :eventId', {
      customerId,
      eventId,
    });
  }

  /** Eventos del cliente: los de vigencia más reciente primero */
  findByCustomer(customerId: string): Promise<EventViewRow[]> {
    return this.view.findWhere(
      'id IN (SELECT event_id FROM event_customers WHERE customer_id = :customerId)',
      { customerId },
      `${ordered('valid_from', 'DESC')}, ${nocase('name')}`,
    );
  }
}
