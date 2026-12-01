import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { Location } from '@/domain/location/location';
import { DuplicateKeyError } from '@/domain/shared/errors';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';
import { LocationDao } from '@/infrastructure/persistence/sqlite/dao/location-dao';
import { SqliteLocationRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-location-repository';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-02T15:00:00.000Z');

let db: Database;

beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db);
});

const row = (overrides: Partial<Parameters<LocationDao['insert']>[0]> = {}) => ({
  id: 'loc-1',
  name: 'AXM',
  label: 'Armenia',
  description: null,
  created_at: NOW.toISOString(),
  updated_at: NOW.toISOString(),
  ...overrides,
});

describe('LocationDao', () => {
  test('inserta, lee, actualiza y borra filas', () => {
    const dao = new LocationDao(db);

    dao.insert(row());
    expect(dao.findById('loc-1')).toEqual(row());

    dao.update(row({ label: 'Armenia, Quindío', updated_at: LATER.toISOString() }));
    expect(dao.findById('loc-1')?.label).toBe('Armenia, Quindío');

    expect(dao.exists('loc-1')).toBe(true);
    expect(dao.deleteById('loc-1')).toBe(1);
    expect(dao.findById('loc-1')).toBeNull();
    expect(dao.exists('loc-1')).toBe(false);
  });

  test('lista por nombre ascendente', () => {
    const dao = new LocationDao(db);
    dao.insert(row({ id: 'b', name: 'BOG', label: 'Bogotá' }));
    dao.insert(row({ id: 'a', name: 'AXM', label: 'Armenia' }));

    expect(dao.findAll().map((r) => r.label)).toEqual(['Armenia', 'Bogotá']);
  });
});

describe('SqliteLocationRepository', () => {
  test('save inserta la primera vez y actualiza después', () => {
    const repository = new SqliteLocationRepository(new LocationDao(db));
    const location = Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'loc-1', now: NOW });

    repository.save(location);
    repository.save(location.update({ label: 'Armenia, Quindío' }, LATER));

    const stored = repository.findById('loc-1')?.toSnapshot();
    expect(stored?.label).toBe('Armenia, Quindío');
    expect(stored?.createdAt).toBe(NOW.toISOString());
    expect(stored?.updatedAt).toBe(LATER.toISOString());
    expect(repository.findAll()).toHaveLength(1);
  });

  test('traduce la violación de unicidad a DuplicateKeyError', () => {
    const repository = new SqliteLocationRepository(new LocationDao(db));
    repository.save(Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'a', now: NOW }));

    const duplicate = Location.create({ name: 'axm', label: 'Otra' }, { id: 'b', now: NOW });

    expect(() => repository.save(duplicate)).toThrow(DuplicateKeyError);
    try {
      repository.save(duplicate);
    } catch (error) {
      expect((error as DuplicateKeyError).fields).toEqual(['name']);
    }
  });

  test('delete dice si había algo que borrar', () => {
    const repository = new SqliteLocationRepository(new LocationDao(db));
    repository.save(Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'a', now: NOW }));

    expect(repository.delete('a')).toBe(true);
    expect(repository.delete('a')).toBe(false);
  });
});
