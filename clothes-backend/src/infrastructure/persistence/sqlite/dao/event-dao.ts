import type { Database } from 'bun:sqlite';
import {
  EVENT_COLUMNS as COLUMNS,
  type EventDaoPort,
  type EventRow,
  type EventSearch as Search,
  type EventSort as Sort,
  type EventViewRow,
} from '../../shared/dao-ports/customer';
import { idList } from '../../shared/dao-ports/table';
import { Table } from './table';
import { View } from './view';
import { EVENT_VIEW_SQL } from '../../shared/views';

/** Acceso a `events` y a sus vínculos con clientes. Solo SQL. */
export class EventDao implements EventDaoPort {
  readonly table: Table<EventRow>;
  readonly view: View<EventViewRow, Search, Sort>;

  constructor(private readonly db: Database) {
    this.table = new Table(db, 'events', COLUMNS, 'name COLLATE NOCASE');
    this.view = new View(db, {
      sql: EVENT_VIEW_SQL,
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
