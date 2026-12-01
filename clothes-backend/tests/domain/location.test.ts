import { describe, expect, test } from 'bun:test';
import { Location } from '@/domain/location/location';
import { ValidationError } from '@/domain/shared/errors';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-02T15:00:00.000Z');

function fieldErrorsOf(work: () => unknown) {
  try {
    work();
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('Se esperaba un ValidationError');
}

describe('Location.create', () => {
  test('normaliza el código a mayúsculas y recorta los textos', () => {
    const location = Location.create(
      { name: ' axm ', label: '  Armenia, Quindío ', description: '' },
      { id: 'loc-1', now: NOW },
    );

    expect(location.toSnapshot()).toEqual({
      id: 'loc-1',
      name: 'AXM',
      label: 'Armenia, Quindío',
      description: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  });

  test('valida el código y el nombre con los mismos mensajes de la app actual', () => {
    const errors = fieldErrorsOf(() =>
      Location.create({ name: 'A X', label: 'A' }, { id: 'loc-1', now: NOW }),
    );

    expect(errors.name).toEqual([
      'El código solo admite letras, números y guiones (ej: AXM)',
    ]);
    expect(errors.label).toEqual(['El nombre es demasiado corto']);
  });

  test('exige el código y el nombre', () => {
    const errors = fieldErrorsOf(() =>
      Location.create({} as never, { id: 'loc-1', now: NOW }),
    );

    expect(errors.name).toEqual(['Campo requerido']);
    expect(errors.label).toEqual(['Campo requerido']);
  });

  test('limita la descripción a 512 caracteres', () => {
    const errors = fieldErrorsOf(() =>
      Location.create(
        { name: 'AXM', label: 'Armenia', description: 'x'.repeat(513) },
        { id: 'loc-1', now: NOW },
      ),
    );

    expect(errors.description).toEqual(['La descripción es demasiado larga']);
  });
});

describe('Location.update', () => {
  const original = Location.create(
    { name: 'AXM', label: 'Armenia', description: 'Sede' },
    { id: 'loc-1', now: NOW },
  );

  test('cambia solo lo que llega y mueve updatedAt', () => {
    const updated = original.update({ label: 'Armenia, Quindío' }, LATER).toSnapshot();

    expect(updated.name).toBe('AXM');
    expect(updated.label).toBe('Armenia, Quindío');
    expect(updated.description).toBe('Sede');
    expect(updated.createdAt).toBe(NOW.toISOString());
    expect(updated.updatedAt).toBe(LATER.toISOString());
  });

  test('una descripción vacía la borra', () => {
    expect(original.update({ description: '' }, LATER).toSnapshot().description).toBeNull();
  });

  test('no muta la instancia original', () => {
    original.update({ name: 'bog' }, LATER);
    expect(original.toSnapshot().name).toBe('AXM');
  });

  test('valida los campos que cambian', () => {
    const errors = fieldErrorsOf(() => original.update({ name: 'x' }, LATER));
    expect(errors.name).toEqual(['El código es demasiado corto']);
  });
});
