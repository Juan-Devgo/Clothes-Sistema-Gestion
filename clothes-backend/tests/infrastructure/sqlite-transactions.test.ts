import { beforeEach, describe, expect, test } from 'bun:test';
import type { LocationRepository } from '@/domain/location/location-repository';
import { Location } from '@/domain/location/location';
import type { TransactionRunner } from '@/domain/shared/ports';
import { createSqlitePersistence } from '@/infrastructure/persistence/sqlite/create-sqlite-persistence';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';
import { FixedClock } from '../support/fakes';

/**
 * Lo propio de SQLite: una sola conexión y la puerta que serializa. Lo común a
 * los motores (firmar, deshacer, anidar) está en `transactions.test.ts`.
 */

const NOW = new Date('2026-07-01T15:00:00.000Z');

let locations: LocationRepository;
let tx: TransactionRunner;

beforeEach(() => {
  const db = openDatabase(':memory:');
  migrate(db);
  // Una sola puerta por conexión, como en el contenedor
  ({ locations, tx } = createSqlitePersistence({ db, clock: new FixedClock() }));
});

const location = (id: string) => Location.create({ name: `LOC-${id}`.toUpperCase(), label: `Lugar ${id}` }, { id, now: NOW });

const labels = async () => (await locations.findAll()).map((entry) => entry.toSnapshot().id);

/** Promesa que se resuelve a mano: sostiene una transacción abierta mientras el test actúa */
function latch() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** Cede el turno varias veces: da tiempo a que lo que pueda avanzar, avance */
const settle = () => Bun.sleep(15);

/** Sigue una promesa para saber si ya terminó sin esperarla */
function watch<T>(promise: Promise<T>) {
  const state = { done: false };
  const result = promise.finally(() => {
    state.done = true;
  });
  return { state, result };
}

describe('transacciones de SQLite con trabajo asíncrono', () => {
  test('una lectura desde fuera espera a la transacción abierta y no ve lo que no se firmó', async () => {
    const hold = latch();
    const writing = tx.run(async () => {
      await locations.save(location('a'));
      await hold.opened;
      throw new Error('se deshace');
    });
    const failed = writing.catch((error: Error) => error.message);
    await settle();

    // La conexión es una sola: sin la puerta, esta lectura vería la fila sin firmar
    const read = watch(labels());
    await settle();
    expect(read.state.done).toBe(false);

    hold.open();
    expect(await failed).toBe('se deshace');
    expect(await read.result).toEqual([]);
  });

  test('una lectura desde fuera ve lo escrito una vez que la transacción firma', async () => {
    const hold = latch();
    const writing = tx.run(async () => {
      await locations.save(location('a'));
      await hold.opened;
    });
    await settle();

    const read = watch(labels());
    await settle();
    expect(read.state.done).toBe(false);

    hold.open();
    await writing;
    expect(await read.result).toEqual(['a']);
  });

  test('una escritura desde fuera no se pierde cuando la transacción abierta se deshace', async () => {
    const hold = latch();
    const failed = tx
      .run(async () => {
        await locations.save(location('dentro'));
        await hold.opened;
        throw new Error('se deshace');
      })
      .catch(() => 'rollback');
    await settle();

    // Sin la puerta, esta fila entraría en la transacción y se iría con el ROLLBACK
    const outside = watch(locations.save(location('fuera')));
    await settle();
    expect(outside.state.done).toBe(false);

    hold.open();
    expect(await failed).toBe('rollback');
    await outside.result;

    expect(await labels()).toEqual(['fuera']);
  });

  test('dos transacciones concurrentes no se mezclan', async () => {
    const log: string[] = [];
    const step = async (name: string, id: string) => {
      log.push(`${name}:inicio`);
      await locations.save(location(id));
      await settle();
      log.push(`${name}:fin`);
    };

    const first = tx.run(() => step('a', 'a'));
    const second = tx.run(() => step('b', 'b'));
    await Promise.all([first, second]);

    expect(log).toEqual(['a:inicio', 'a:fin', 'b:inicio', 'b:fin']);
    expect(await labels()).toEqual(['a', 'b']);
  });

  test('si una transacción falla, la que esperaba su turno corre limpia', async () => {
    const first = tx.run(async () => {
      await locations.save(location('a'));
      await settle();
      throw new Error('falla la primera');
    });
    const second = tx.run(async () => {
      expect(await labels()).toEqual([]);
      await locations.save(location('b'));
    });

    await expect(first).rejects.toThrow('falla la primera');
    await second;
    expect(await labels()).toEqual(['b']);
  });

  test('lo que queda colgado de una transacción ya cerrada deja de contarse como suyo', async () => {
    let straggler!: () => Promise<void>;
    await tx.run(async () => {
      // Se capta dentro del contexto, pero se ejecuta cuando la transacción ya terminó
      straggler = async () => {
        await settle();
        await locations.save(location('tarde'));
      };
    });

    const hold = latch();
    const other = tx.run(async () => {
      await hold.opened;
    });
    await settle();

    const late = watch(straggler());
    await settle();
    expect(late.state.done).toBe(false);

    hold.open();
    await other;
    await late.result;
    expect(await labels()).toEqual(['tarde']);
  });
});
