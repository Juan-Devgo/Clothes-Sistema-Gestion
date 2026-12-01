import * as z from 'zod';
import type { DayKey } from '@/domain/shared/dates';
import { changedProps, Entity, newProps, type EntityMeta, type EntitySnapshot } from '@/domain/shared/entity';
import { ValidationError } from '@/domain/shared/errors';
import { day, text } from '@/domain/shared/fields';
import { listSpec } from '@/domain/shared/list-query';

export interface EventSnapshot extends EntitySnapshot {
  name: string;
  description: string;
  /** Los eventos migrados pueden no tener vigencia */
  validFrom: DayKey | null;
  validTo: DayKey | null;
}

export interface EventView extends EventSnapshot {
  customersCount: number;
  productsCount: number;
}

export interface CreateEventInput {
  name: string;
  description: string;
  validFrom: string;
  validTo: string;
}

export type UpdateEventInput = Partial<CreateEventInput>;

export const EVENT_LIST = listSpec(['name', 'description'], ['name', 'validFrom', 'validTo', 'createdAt']);

// Mismas reglas y mensajes que `clothes/types/event/schemas.ts`
const createSchema = z.object({
  name: text(3, 64, { short: 'El nombre es demasiado corto', long: 'El nombre es demasiado largo' }),
  description: text(3, 512, {
    short: 'La descripción es demasiado corta',
    long: 'La descripción es demasiado larga',
  }),
  validFrom: day,
  validTo: day,
});
const updateSchema = createSchema.partial();

/** La vigencia se revisa sobre el resultado: un cambio parcial se compara con lo que ya había */
function checkRange<S extends Pick<EventSnapshot, 'validFrom' | 'validTo'>>(props: S): S {
  if (props.validFrom && props.validTo && props.validFrom > props.validTo) {
    throw new ValidationError({ validTo: ['La fecha final debe ser posterior o igual a la inicial'] });
  }
  return props;
}

export class Event extends Entity<EventSnapshot> {
  static create(input: CreateEventInput, meta: EntityMeta): Event {
    return new Event(checkRange(newProps(createSchema, input, meta)));
  }

  static restore(snapshot: EventSnapshot): Event {
    return new Event({ ...snapshot });
  }

  update(changes: UpdateEventInput, now: Date): Event {
    return new Event(checkRange(changedProps(this.props, updateSchema, changes, now)));
  }
}
