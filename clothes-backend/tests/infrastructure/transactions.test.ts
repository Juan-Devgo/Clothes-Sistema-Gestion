import { expect, test } from 'bun:test';
import { Location } from '@/domain/location/location';
import { describeEachEngine, useTestDatabase } from '../support/engines';

const NOW = new Date('2026-07-01T15:00:00.000Z');

const location = (id: string) => Location.create({ name: `LOC-${id}`.toUpperCase(), label: `Lugar ${id}` }, { id, now: NOW });

/** Cede el turno: da tiempo a que lo que pueda avanzar, avance */
const settle = () => Bun.sleep(15);

describeEachEngine('transacciones con trabajo asíncrono', (engine) => {
  const db = useTestDatabase(engine);
  const ids = async () => (await db().persistence.locations.findAll()).map((entry) => entry.toSnapshot().id);

  test('firma lo escrito cuando el trabajo termina', async () => {
    const { tx, locations } = db().persistence;
    const result = await tx.run(async () => {
      await locations.save(location('a'));
      await settle();
      await locations.save(location('b'));
      return 'listo';
    });

    expect(result).toBe('listo');
    expect(await ids()).toEqual(['a', 'b']);
  });

  test('deshace todo y propaga el error cuando el trabajo rechaza', async () => {
    const { tx, locations } = db().persistence;
    const failure = new Error('falla a mitad');

    await expect(
      tx.run(async () => {
        await locations.save(location('a'));
        await settle();
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(await ids()).toEqual([]);
  });

  test('un run anidado en el mismo contexto solo ejecuta el trabajo y se deshace con el externo', async () => {
    const { tx, locations } = db().persistence;
    await expect(
      tx.run(async () => {
        await locations.save(location('a'));
        await tx.run(() => locations.save(location('b')));
        // Dentro de la transacción se ve lo escrito sin firmar
        expect(await ids()).toEqual(['a', 'b']);
        throw new Error('el externo falla');
      }),
    ).rejects.toThrow('el externo falla');

    expect(await ids()).toEqual([]);

    await tx.run(async () => {
      await tx.run(() => locations.save(location('c')));
    });
    expect(await ids()).toEqual(['c']);
  });

  test('desde fuera no se ve lo que la transacción no firmó', async () => {
    const { tx, locations } = db().persistence;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writing = tx
      .run(async () => {
        await locations.save(location('a'));
        await held;
        throw new Error('se deshace');
      })
      .catch((error: Error) => error.message);
    await settle();

    // SQLite espera a que la transacción termine; Postgres lee lo ya firmado
    const read = ids();
    await settle();
    release();

    expect(await writing).toBe('se deshace');
    expect(await read).toEqual([]);
  });

  test('una violación dentro de la transacción la deshace entera', async () => {
    const { tx, locations } = db().persistence;
    await expect(
      tx.run(async () => {
        await locations.save(location('a'));
        await locations.save(Location.create({ name: 'LOC-A', label: 'Otro' }, { id: 'b', now: NOW }));
      }),
    ).rejects.toThrow();

    expect(await ids()).toEqual([]);
  });
});
