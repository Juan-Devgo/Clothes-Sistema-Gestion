import type { Database } from 'bun:sqlite';
import type { AccountState } from '@/domain/catalog/states';
import type { CUSTOMER_LIST } from '@/domain/customer/customer';
import { Table } from './table';
import { View, type Direction } from './view';

export interface CustomerRow {
  id: string;
  first_name: string;
  last_name: string;
  phone: string;
  email: string | null;
  birthdate: string | null;
  tastes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerViewRow extends CustomerRow {
  account_id: string | null;
  account_state: AccountState | null;
}

type Search = (typeof CUSTOMER_LIST.searchable)[number];
type Sort = (typeof CUSTOMER_LIST.sortable)[number];

const COLUMNS = [
  'id',
  'first_name',
  'last_name',
  'phone',
  'email',
  'birthdate',
  'tastes',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof CustomerRow)[];

const BY_NAME = 'first_name COLLATE NOCASE, last_name COLLATE NOCASE';

const VIEW_SQL = `
  SELECT ${COLUMNS.map((column) => `c.${column}`).join(', ')},
         a.id AS account_id,
         a.state AS account_state
    FROM customers c
    LEFT JOIN accounts a ON a.customer_id = c.id`;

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
export class CustomerDao {
  readonly table: Table<CustomerRow>;
  readonly view: View<CustomerViewRow, Search, Sort>;

  constructor(db: Database) {
    this.table = new Table(db, 'customers', COLUMNS, BY_NAME);
    this.view = new View(db, {
      sql: VIEW_SQL,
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
