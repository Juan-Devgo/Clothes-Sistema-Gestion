import type { Database } from 'bun:sqlite';
import type { EVENT_LIST } from '@/domain/event/event';
import { idList, Table } from './table';
import { View } from './view';

export interface EventRow {
  id: string;
  name: string;
  description: string;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventViewRow extends EventRow {
  customers_count: number;
  products_count: number;
}

type Search = (typeof EVENT_LIST.searchable)[number];
type Sort = (typeof EVENT_LIST.sortable)[number];

const COLUMNS = [
  'id',
  'name',
  'description',
  'valid_from',
  'valid_to',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof EventRow)[];

const VIEW_SQL = `
  SELECT ${COLUMNS.map((column) => `e.${column}`).join(', ')},
         (SELECT COUNT(*) FROM event_customers ec WHERE ec.event_id = e.id) AS customers_count,
         (SELECT COUNT(*) FROM event_products ep WHERE ep.event_id = e.id) AS products_count
    FROM events e`;

/** Acceso a `events` y a sus vínculos con clientes. Solo SQL. */
export class EventDao {
  readonly table: Table<EventRow>;
  readonly view: View<EventViewRow, Search, Sort>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'events', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: VIEW_SQL,
      search: { name: 'name', description: 'description' },
      sort: {
        name: 'name COLLATE NOCASE',
        validFrom: 'valid_from',
        validTo: 'valid_to',
        createdAt: 'created_at',
      },
      defaultOrder: 'name COLLATE NOCASE',
    });
  }

  /** Devuelve cuántos vínculos nuevos se crearon; los repetidos se ignoran */
  linkCustomer(customerId: string, eventIds: readonly string[]): number {
    return this.db
      .query(
        `INSERT OR IGNORE INTO event_customers (event_id, customer_id)
         SELECT DISTINCT value, $customerId FROM json_each($ids)`,
      )
      .run({ customerId, ids: idList(eventIds) }).changes;
  }

  unlinkCustomer(customerId: string, eventId: string): number {
    return this.db
      .query('DELETE FROM event_customers WHERE customer_id = $customerId AND event_id = $eventId')
      .run({ customerId, eventId }).changes;
  }

  /** Eventos del cliente: los de vigencia más reciente primero */
  findByCustomer(customerId: string): EventViewRow[] {
    return this.view.findWhere(
      `id IN (SELECT event_id FROM event_customers WHERE customer_id = $customerId)`,
      { customerId },
      'valid_from DESC, name COLLATE NOCASE',
    );
  }
}
