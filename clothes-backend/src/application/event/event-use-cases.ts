import type { CustomerRepository } from '@/domain/customer/customer-repository';
import { Event, type EventView, type UpdateEventInput } from '@/domain/event/event';
import type { EventRepository } from '@/domain/event/event-repository';
import { NotFoundError, ValidationError } from '@/domain/shared/errors';
import { bulkUseCases } from '../shared/bulk';
import { crudUseCases, type UseCaseDeps } from '../shared/crud';
import { guarded, saveErrors } from '../shared/errors';
import { customerNotFound } from '../customer/customer-use-cases';

function requireCustomer(customers: CustomerRepository, customerId: string): void {
  if (!customers.findById(customerId)) throw customerNotFound();
}

/** Eventos de un cliente (pestaña Eventos de la cuenta) */
export class ListCustomerEvents {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly events: EventRepository,
  ) {}

  execute(customerId: string): EventView[] {
    requireCustomer(this.customers, customerId);
    return this.events.findByCustomer(customerId);
  }
}

export class LinkCustomerEvents {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly events: EventRepository,
  ) {}

  execute(customerId: string, eventIds: readonly string[]): { linked: number } {
    if (eventIds.length === 0) throw new ValidationError({ eventIds: ['Debe seleccionar al menos un evento.'] });
    requireCustomer(this.customers, customerId);

    const linked = guarded(
      () => this.events.linkCustomer(customerId, eventIds),
      saveErrors({ duplicate: 'El evento ya está vinculado.', reference: () => new NotFoundError('Uno de los eventos no existe.') }),
    );
    return { linked };
  }
}

/** Solo rompe el vínculo: el evento sigue con el resto de sus participantes */
export class UnlinkCustomerEvent {
  constructor(private readonly events: EventRepository) {}

  execute(customerId: string, eventId: string): void {
    if (!this.events.unlinkCustomer(customerId, eventId)) {
      throw new NotFoundError('El evento no está vinculado al cliente.');
    }
  }
}

/** Borrar un evento borra sus vínculos con clientes y productos */
export function buildEventUseCases(events: EventRepository, customers: CustomerRepository, deps: UseCaseDeps) {
  const module = {
    repository: events,
    create: Event.create,
    update: (event: Event, changes: UpdateEventInput, now: Date) => event.update(changes, now),
    notFound: () => new NotFoundError('El evento no existe.'),
    saveErrors: saveErrors({ duplicate: 'Ya existe un evento con esos datos.' }),
  };

  return {
    events: { ...crudUseCases(module, deps), ...bulkUseCases(module, deps) },
    customerEvents: {
      list: new ListCustomerEvents(customers, events),
      link: new LinkCustomerEvents(customers, events),
      unlink: new UnlinkCustomerEvent(events),
    },
  };
}
