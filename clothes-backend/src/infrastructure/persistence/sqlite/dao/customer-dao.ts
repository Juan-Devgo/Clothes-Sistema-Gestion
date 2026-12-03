import type { Database } from 'bun:sqlite';
import {
  CUSTOMER_COLUMNS as COLUMNS,
  type CustomerDaoPort,
  type CustomerRow,
  type CustomerSearch as Search,
  type CustomerSort as Sort,
  type CustomerViewRow,
} from '../../shared/dao-ports/customer';
import { Table } from './table';
import { View, type Direction } from './view';
import { CUSTOMER_VIEW_SQL } from '../../shared/views';

const BY_NAME = 'first_name COLLATE NOCASE, last_name COLLATE NOCASE';

/**
 * Orden por el próximo cumpleaños: primero los que faltan este año (desde
 * `$todayMd`, el `MM-DD` de hoy), luego los del año siguiente. Los clientes sin
 * fecha van siempre al final. `DESC` invierte el recorrido.
 */
function byBirthday(dir: Direction): string {
  const monthDay = 'substr(birthdate, 6, 5)';
  return `birthdate IS NULL, (${monthDay} < $todayMd) ${dir}, ${monthDay} ${dir}`;
}

/** Acceso a `customers`. Solo SQL. */
export class CustomerDao implements CustomerDaoPort {
  readonly table: Table<CustomerRow>;
  readonly view: View<CustomerViewRow, Search, Sort>;

  constructor(db: Database) {
    this.table = new Table(db, 'customers', COLUMNS, BY_NAME);
    this.view = new View(db, {
      sql: CUSTOMER_VIEW_SQL,
      search: { name: `first_name || ' ' || last_name`, phone: 'phone', email: 'email' },
      sort: {
        firstName: 'first_name COLLATE NOCASE',
        lastName: 'last_name COLLATE NOCASE',
        phone: 'phone',
        email: 'email',
        birthdate: byBirthday,
        createdAt: 'created_at',
      },
      defaultOrder: BY_NAME,
    });
  }
}
