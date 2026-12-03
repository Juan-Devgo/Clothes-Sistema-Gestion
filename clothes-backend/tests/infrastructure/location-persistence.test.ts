import { describe, expect, test } from 'bun:test';
import { Location } from '@/domain/location/location';
import { DuplicateKeyError } from '@/domain/shared/errors';
import type { LocationRow } from '@/infrastructure/persistence/shared/dao-ports/location';
import { describeEachEngine, useTestDatabase } from '../support/engines';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-02T15:00:00.000Z');

const row = (overrides: Partial<LocationRow> = {}): LocationRow => ({
  id: 'loc-1',
  name: 'AXM',
  label: 'Armenia',
  description: null,
  created_at: NOW.toISOString(),
  updated_at: NOW.toISOString(),
  ...overrides,
});

describeEachEngine('persistencia de ubicaciones', (engine) => {
  const db = useTestDatabase(engine);

  describe('LocationDao', () => {
    test('inserta, lee, actualiza y borra filas', async () => {
      const dao = db().daos.locations;

      await dao.insert(row());
      expect(await dao.findById('loc-1')).toEqual(row());

      await dao.update(row({ label: 'Armenia, Quindío', updated_at: LATER.toISOString() }));
      expect((await dao.findById('loc-1'))?.label).toBe('Armenia, Quindío');

      expect(await dao.exists('loc-1')).toBe(true);
      expect(await dao.deleteById('loc-1')).toBe(1);
      expect(await dao.findById('loc-1')).toBeNull();
      expect(await dao.exists('loc-1')).toBe(false);
    });

    test('lista por nombre ascendente', async () => {
      const dao = db().daos.locations;
      await dao.insert(row({ id: 'b', name: 'BOG', label: 'Bogotá' }));
      await dao.insert(row({ id: 'a', name: 'AXM', label: 'Armenia' }));

      expect((await dao.findAll()).map((r) => r.label)).toEqual(['Armenia', 'Bogotá']);
    });
  });

  describe('LocationRepository', () => {
    test('save inserta la primera vez y actualiza después', async () => {
      const repository = db().persistence.locations;
      const location = Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'loc-1', now: NOW });

      await repository.save(location);
      await repository.save(location.update({ label: 'Armenia, Quindío' }, LATER));

      const stored = (await repository.findById('loc-1'))?.toSnapshot();
      expect(stored?.label).toBe('Armenia, Quindío');
      expect(stored?.createdAt).toBe(NOW.toISOString());
      expect(stored?.updatedAt).toBe(LATER.toISOString());
      expect(await repository.findAll()).toHaveLength(1);
    });

    test('traduce la violación de unicidad a DuplicateKeyError', async () => {
      const repository = db().persistence.locations;
      await repository.save(Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'a', now: NOW }));

      const duplicate = Location.create({ name: 'axm', label: 'Otra' }, { id: 'b', now: NOW });

      await expect(repository.save(duplicate)).rejects.toThrow(DuplicateKeyError);
      try {
        await repository.save(duplicate);
      } catch (error) {
        expect((error as DuplicateKeyError).fields).toEqual(['name']);
      }
    });

    test('delete dice si había algo que borrar', async () => {
      const repository = db().persistence.locations;
      await repository.save(Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'a', now: NOW }));

      expect(await repository.delete('a')).toBe(true);
      expect(await repository.delete('a')).toBe(false);
    });
  });
});
