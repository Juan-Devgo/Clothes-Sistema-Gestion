import { beforeEach, describe, expect, test } from 'bun:test';
import { CreateLocation } from '@/application/location/create-location';
import { DeleteLocation } from '@/application/location/delete-location';
import { GetLocation } from '@/application/location/get-location';
import { ListLocations } from '@/application/location/list-locations';
import { UpdateLocation } from '@/application/location/update-location';
import { ConflictError, NotFoundError, ValidationError } from '@/domain/shared/errors';
import { FixedClock, SequentialIds } from '../support/fakes';
import { InMemoryLocationRepository } from '../support/in-memory-location-repository';

let locations: InMemoryLocationRepository;
let clock: FixedClock;
let ids: SequentialIds;

beforeEach(() => {
  locations = new InMemoryLocationRepository();
  clock = new FixedClock();
  ids = new SequentialIds('loc');
});

const create = () => new CreateLocation(locations, ids, clock);

describe('CreateLocation', () => {
  test('crea la ubicación y devuelve su snapshot', async () => {
    const created = await create().execute({ name: 'axm', label: 'Armenia, Quindío' });

    expect(created).toEqual({
      id: 'loc-0001',
      name: 'AXM',
      label: 'Armenia, Quindío',
      description: null,
      createdAt: '2026-07-01T15:00:00.000Z',
      updatedAt: '2026-07-01T15:00:00.000Z',
    });
    expect(await locations.findById('loc-0001')).not.toBeNull();
  });

  test('un código o nombre repetido es un conflicto con mensaje para el usuario', async () => {
    await create().execute({ name: 'AXM', label: 'Armenia' });

    await expect(create().execute({ name: 'AXM', label: 'Otra' })).rejects.toThrow(
      new ConflictError('Ya existe una ubicación con ese código o nombre.'),
    );
  });

  test('propaga los errores de validación del dominio', async () => {
    await expect(create().execute({ name: '', label: '' })).rejects.toThrow(ValidationError);
  });
});

describe('UpdateLocation', () => {
  test('actualiza y mueve updatedAt', async () => {
    const { id } = await create().execute({ name: 'AXM', label: 'Armenia' });
    clock.advance(60_000);

    const updated = await new UpdateLocation(locations, clock).execute(id, { label: 'Armenia, Q.' });

    expect(updated.label).toBe('Armenia, Q.');
    expect(updated.updatedAt).toBe('2026-07-01T15:01:00.000Z');
  });

  test('una ubicación inexistente es NotFound', async () => {
    await expect(new UpdateLocation(locations, clock).execute('nada', { label: 'X' })).rejects.toThrow(
      NotFoundError,
    );
  });

  test('chocar con otra ubicación es un conflicto', async () => {
    await create().execute({ name: 'AXM', label: 'Armenia' });
    const { id } = await create().execute({ name: 'BOG', label: 'Bogotá' });

    await expect(new UpdateLocation(locations, clock).execute(id, { name: 'AXM' })).rejects.toThrow(
      ConflictError,
    );
  });
});

describe('GetLocation / ListLocations / DeleteLocation', () => {
  test('lee una, lista todas por nombre y borra', async () => {
    await create().execute({ name: 'BOG', label: 'Bogotá' });
    const { id } = await create().execute({ name: 'AXM', label: 'Armenia' });

    expect((await new GetLocation(locations).execute(id)).name).toBe('AXM');
    expect((await new ListLocations(locations).execute()).map((l) => l.label)).toEqual([
      'Armenia',
      'Bogotá',
    ]);

    await new DeleteLocation(locations).execute(id);

    await expect(new GetLocation(locations).execute(id)).rejects.toThrow(NotFoundError);
    await expect(new DeleteLocation(locations).execute(id)).rejects.toThrow(NotFoundError);
  });
});
