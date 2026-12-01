import type { ListQueryOf } from '@/domain/shared/list-query';
import type { BulkRepository, CrudRepository } from '@/domain/shared/repository';
import type { Event, EVENT_LIST, EventView } from './event';

export interface EventRepository
  extends CrudRepository<Event, EventView, ListQueryOf<typeof EVENT_LIST>>,
    BulkRepository<Event> {
  /**
   * Vincula los eventos al cliente; los que ya estaban se ignoran. Devuelve
   * cuántos vínculos nuevos hubo. @throws ForeignKeyError si un evento no existe.
   */
  linkCustomer(customerId: string, eventIds: readonly string[]): number;

  /** `true` si el vínculo existía */
  unlinkCustomer(customerId: string, eventId: string): boolean;

  /** Eventos del cliente, del más reciente al más antiguo */
  findByCustomer(customerId: string): EventView[];
}
