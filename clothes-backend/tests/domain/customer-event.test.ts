import { describe, expect, test } from 'bun:test';
import { Customer } from '@/domain/customer/customer';
import { Event } from '@/domain/event/event';
import { fieldErrorsOf } from '../support/errors';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-02T15:00:00.000Z');
const meta = { id: 'c-1', now: NOW };

const ana = { firstName: ' Ana ', lastName: 'Pérez', phone: '+573001234567' };

describe('Customer', () => {
  test('normaliza los datos y deja en null lo opcional vacío', () => {
    const customer = Customer.create({ ...ana, email: ' ANA@Example.com', birthdate: '', tastes: ' ' }, meta);

    expect(customer.toSnapshot()).toEqual({
      id: 'c-1',
      firstName: 'Ana',
      lastName: 'Pérez',
      phone: '+573001234567',
      email: 'ana@example.com',
      birthdate: null,
      tastes: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  });

  test('valida nombres, teléfono, correo y fecha con los mensajes de la app anterior', () => {
    const errors = fieldErrorsOf(() =>
      Customer.create({ firstName: 'A1', lastName: 'Pé', phone: '300', email: 'x', birthdate: '2026-02-30' }, meta),
    );

    expect(errors).toEqual({
      firstName: ['El nombre es demasiado corto', 'El nombre solo puede contener letras y espacios'],
      lastName: ['El apellido es demasiado corto'],
      phone: ['El teléfono solo puede contener números y debe incluir el código de país que inicia con +'],
      email: ['Ingrese un correo electrónico válido'],
      birthdate: ['El formato de la fecha debe ser YYYY-MM-DD'],
    });
  });

  test('update parcial', () => {
    const customer = Customer.create({ ...ana, birthdate: '1990-05-20' }, meta);
    const updated = customer.update({ birthdate: null, tastes: 'Rojo' }, LATER).toSnapshot();

    expect(updated).toMatchObject({ firstName: 'Ana', birthdate: null, tastes: 'Rojo', updatedAt: LATER.toISOString() });
  });
});

describe('Event', () => {
  const feria = { name: 'Feria', description: 'Feria de madres', validFrom: '2026-05-01', validTo: '2026-05-10' };

  test('crea con vigencia y valida su orden', () => {
    expect(Event.create(feria, meta).toSnapshot()).toMatchObject(feria);

    expect(fieldErrorsOf(() => Event.create({ ...feria, validTo: '2026-04-30' }, meta))).toEqual({
      validTo: ['La fecha final debe ser posterior o igual a la inicial'],
    });
    expect(fieldErrorsOf(() => Event.create({ name: 'Fe' } as never, meta))).toEqual({
      name: ['El nombre es demasiado corto'],
      description: ['Campo requerido'],
      validFrom: ['Campo requerido'],
      validTo: ['Campo requerido'],
    });
  });

  test('update revisa la vigencia contra los valores que ya tenía', () => {
    const event = Event.create(feria, meta);

    expect(fieldErrorsOf(() => event.update({ validFrom: '2026-06-01' }, LATER))).toEqual({
      validTo: ['La fecha final debe ser posterior o igual a la inicial'],
    });
    expect(event.update({ validTo: '2026-05-31' }, LATER).toSnapshot().validTo).toBe('2026-05-31');
  });

  test('un evento heredado sin vigencia se restaura y se puede editar', () => {
    const legacy = Event.restore({
      id: 'e-1',
      name: 'Antiguo',
      description: '',
      validFrom: null,
      validTo: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });

    expect(legacy.update({ name: 'Antiguo 2' }, LATER).toSnapshot()).toMatchObject({ name: 'Antiguo 2', validFrom: null });
  });
});
