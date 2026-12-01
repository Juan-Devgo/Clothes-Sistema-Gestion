import * as z from 'zod';
import type { AccountState } from '@/domain/catalog/states';
import type { DayKey } from '@/domain/shared/dates';
import { changedProps, Entity, newProps, type EntityMeta, type EntitySnapshot } from '@/domain/shared/entity';
import { day, email, nullable, phone, REQUIRED } from '@/domain/shared/fields';
import { listSpec } from '@/domain/shared/list-query';

export interface CustomerSnapshot extends EntitySnapshot {
  firstName: string;
  lastName: string;
  /** E.164, único */
  phone: string;
  email: string | null;
  birthdate: DayKey | null;
  tastes: string | null;
}

/** Cliente con el estado de su cuenta */
export interface CustomerView extends CustomerSnapshot {
  account: { id: string; state: AccountState } | null;
}

export interface CreateCustomerInput {
  firstName: string;
  lastName: string;
  phone: string;
  email?: string | null;
  birthdate?: string | null;
  tastes?: string | null;
}

export type UpdateCustomerInput = Partial<CreateCustomerInput>;

/** `name` busca en el nombre completo; ordenar por `birthdate` es por el próximo cumpleaños */
export const CUSTOMER_LIST = listSpec(
  ['name', 'phone', 'email'],
  ['firstName', 'lastName', 'phone', 'email', 'birthdate', 'createdAt'],
);

// Mismas reglas y mensajes que `clothes/types/customer/schemas.ts`
const LETTERS = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s*]+$/;

function personName(label: 'nombre' | 'apellido') {
  return z
    .string(REQUIRED)
    .trim()
    .min(3, `El ${label} es demasiado corto`)
    .max(32, `El ${label} es demasiado largo`)
    .regex(LETTERS, `El ${label} solo puede contener letras y espacios`);
}

const fields = {
  firstName: personName('nombre'),
  lastName: personName('apellido'),
  phone: phone('El teléfono solo puede contener números y debe incluir el código de país que inicia con +'),
  email: nullable(email('Ingrese un correo electrónico válido')),
  birthdate: nullable(day),
  tastes: nullable(z.string().trim().max(1024, 'Los gustos son demasiado largos')),
};

const createSchema = z.object(fields);
const updateSchema = createSchema.partial();

export class Customer extends Entity<CustomerSnapshot> {
  static create(input: CreateCustomerInput, meta: EntityMeta): Customer {
    return new Customer(newProps(createSchema, input, meta));
  }

  static restore(snapshot: CustomerSnapshot): Customer {
    return new Customer({ ...snapshot });
  }

  update(changes: UpdateCustomerInput, now: Date): Customer {
    return new Customer(changedProps(this.props, updateSchema, changes, now));
  }
}
