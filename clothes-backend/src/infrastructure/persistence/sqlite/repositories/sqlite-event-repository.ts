import { Event, type EventView } from '@/domain/event/event';
import type { EventRepository } from '@/domain/event/event-repository';
import type { EventDao, EventRow, EventViewRow } from '../dao/event-dao';
import { translateConstraintViolation } from '../sqlite-errors';
import { SqliteCrudRepository } from './sqlite-crud-repository';

function toRow(event: Event): EventRow {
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

function toSnapshot(row: EventRow) {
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

function toView(row: EventViewRow): EventView {
  return { ...toSnapshot(row), customersCount: row.customers_count, productsCount: row.products_count };
}

export class SqliteEventRepository
  extends SqliteCrudRepository<Event, EventView, EventRow, EventViewRow, string, string>
  implements EventRepository
{
  constructor(private readonly events: EventDao) {
    super(events, { toRow, toEntity: (row) => Event.restore(toSnapshot(row)), toView });
  }

  linkCustomer(customerId: string, eventIds: readonly string[]): number {
    return translateConstraintViolation(() => this.events.linkCustomer(customerId, eventIds));
  }

  unlinkCustomer(customerId: string, eventId: string): boolean {
    return this.events.unlinkCustomer(customerId, eventId) > 0;
  }

  findByCustomer(customerId: string): EventView[] {
    return this.events.findByCustomer(customerId).map(toView);
  }
}
