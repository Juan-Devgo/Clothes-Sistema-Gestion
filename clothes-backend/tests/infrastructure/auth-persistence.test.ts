import { describe, expect, test } from 'bun:test';
import { AuthCode } from '@/domain/auth/auth-code';
import { PendingRegistration } from '@/domain/auth/pending-registration';
import { Session } from '@/domain/auth/session';
import { User } from '@/domain/auth/user';
import { DuplicateKeyError } from '@/domain/shared/errors';
import { describeEachEngine, useTestDatabase } from '../support/engines';
import { memoryDb } from '../support/sqlite';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-01T15:05:00.000Z');

const aUser = (overrides: Partial<{ id: string; username: string; email: string }> = {}) =>
  User.register({
    id: overrides.id ?? 'user-1',
    username: overrides.username ?? 'Vendedora Uno',
    email: overrides.email ?? 'ana@example.com',
    passwordHash: 'hash-1',
    now: NOW,
  });

describeEachEngine('persistencia de autenticación', (engine) => {
  const db = useTestDatabase(engine);

  describe('UserRepository', () => {
    test('inserta, busca por correo sin importar mayúsculas y actualiza', async () => {
      const users = db().persistence.users;
      await users.save(aUser());

      expect((await users.findByEmail('ANA@example.com'))?.id).toBe('user-1');
      expect(await users.existsByUsername('Vendedora Uno')).toBe(true);
      expect(await users.existsByUsername('Otra')).toBe(false);

      await users.save((await users.findById('user-1'))!.withPasswordHash('hash-2', LATER));
      const stored = (await users.findById('user-1'))!.toSnapshot();
      expect(stored.passwordHash).toBe('hash-2');
      expect(stored.createdAt).toBe(NOW.toISOString());
      expect(stored.updatedAt).toBe(LATER.toISOString());
    });

    test('correo o nombre repetido es DuplicateKeyError con el campo', async () => {
      const users = db().persistence.users;
      await users.save(aUser());

      const emailError = await (async () => {
        try {
          await users.save(aUser({ id: 'user-2', username: 'Otra Persona', email: 'ANA@example.com' }));
        } catch (error) {
          return error;
        }
      })();
      expect(emailError).toBeInstanceOf(DuplicateKeyError);
      expect((emailError as DuplicateKeyError).fields).toEqual(['email']);

      await expect(users.save(aUser({ id: 'user-3', email: 'otra@example.com' }))).rejects.toThrow(DuplicateKeyError);
    });
  });

  describe('SessionRepository', () => {
    test('busca por hash del token y borra por token o por usuario', async () => {
      await db().persistence.users.save(aUser());
      const sessions = db().persistence.sessions;
      const start = (id: string) => Session.start({ id, userId: 'user-1', tokenHash: `hash-${id}`, now: NOW, ttlMs: 1000 });

      await sessions.save(start('s-1'));
      await sessions.save(start('s-2'));
      await sessions.save(start('s-3'));

      expect((await sessions.findByTokenHash('hash-s-1'))?.toSnapshot()).toEqual(start('s-1').toSnapshot());

      await sessions.deleteByTokenHash('hash-s-1');
      expect(await sessions.findByTokenHash('hash-s-1')).toBeNull();

      expect(await sessions.deleteByUser('user-1', 's-3')).toBe(1);
      expect(await sessions.findByTokenHash('hash-s-3')).not.toBeNull();
      expect(await sessions.deleteByUser('user-1')).toBe(1);
    });

    test('borrar el usuario borra sus sesiones', async () => {
      await db().persistence.users.save(aUser());
      const sessions = db().persistence.sessions;
      await sessions.save(Session.start({ id: 's-1', userId: 'user-1', tokenHash: 'h', now: NOW, ttlMs: 1000 }));

      await db().query("DELETE FROM users WHERE id = 'user-1'");
      expect(await sessions.findByTokenHash('h')).toBeNull();
    });
  });

  describe('AuthCodeRepository', () => {
    const issue = (id: string, now = NOW) =>
      AuthCode.issue({ id, email: 'ana@example.com', purpose: 'REGISTER', codeHash: `h-${id}`, now });

    test('devuelve el último sin usar del propósito y guarda los intentos', async () => {
      const codes = db().persistence.codes;
      await codes.save(issue('c-1'));
      await codes.save(issue('c-2', LATER));
      await codes.save(
        AuthCode.issue({ id: 'c-3', email: 'ana@example.com', purpose: 'RESET_PASSWORD', codeHash: 'h', now: LATER }),
      );

      const latest = await codes.findLatestUnused('ANA@example.com', 'REGISTER');
      expect(latest?.id).toBe('c-2');

      await codes.save(latest!.withFailedAttempt());
      expect((await codes.findLatestUnused('ana@example.com', 'REGISTER'))?.toSnapshot().attempts).toBe(1);
    });

    test('spend gasta el código una sola vez, aunque dos lo intenten a la vez', async () => {
      const codes = db().persistence.codes;
      await codes.save(issue('c-1'));
      const code = (await codes.findLatestUnused('ana@example.com', 'REGISTER'))!;

      const spent = await Promise.all([codes.spend(code, LATER), codes.spend(code, LATER)]);

      expect(spent.toSorted()).toEqual([false, true]);
      expect(await codes.findLatestUnused('ana@example.com', 'REGISTER')).toBeNull();
      expect(await codes.spend(code, LATER)).toBe(false);
    });

    test('revokeUnused deja inservibles solo los del propósito', async () => {
      const codes = db().persistence.codes;
      await codes.save(issue('c-1'));
      await codes.save(
        AuthCode.issue({ id: 'c-2', email: 'ana@example.com', purpose: 'RESET_PASSWORD', codeHash: 'h', now: NOW }),
      );

      await codes.revokeUnused('ana@example.com', 'REGISTER', LATER);

      expect(await codes.findLatestUnused('ana@example.com', 'REGISTER')).toBeNull();
      expect((await codes.findLatestUnused('ana@example.com', 'RESET_PASSWORD'))?.id).toBe('c-2');
    });
  });

  describe('PendingRegistrationRepository', () => {
    test('una nueva solicitud con el mismo correo reemplaza la anterior', async () => {
      const pending = db().persistence.pending;
      const create = (id: string, username: string) =>
        PendingRegistration.create({ id, username, email: 'ana@example.com', passwordHash: 'h', now: NOW });

      await pending.save(create('p-1', 'Vendedora Uno'));
      await pending.save(create('p-2', 'Vendedora Dos'));

      expect((await pending.findByEmail('ANA@example.com'))?.toSnapshot()).toEqual(create('p-2', 'Vendedora Dos').toSnapshot());

      await pending.deleteByEmail('ana@example.com');
      expect(await pending.findByEmail('ana@example.com')).toBeNull();
    });
  });

  describe('migraciones: borrar una venta borra sus abonos', () => {
    async function seedSale() {
      const now = NOW.toISOString();
      await db().query(
        `INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at)
         VALUES ('cus-1', 'Ana', 'Pérez', '3000000000', :now, :now)`,
        { now },
      );
      await db().query(
        `INSERT INTO accounts (id, customer_id, created_at, updated_at) VALUES ('acc-1', 'cus-1', :now, :now)`,
        { now },
      );
      await db().query(
        `INSERT INTO sales (id, customer_id, method, state, currency, created_at, updated_at)
         VALUES ('sale-1', 'cus-1', 'CASH', 'CREDIT', 'COP', :now, :now)`,
        { now },
      );
      const payment = (id: string, saleId: string | null) =>
        db().query(
          `INSERT INTO account_payments (id, account_id, sale_id, method, amount_minor, currency, created_at, updated_at)
           VALUES (:id, 'acc-1', :saleId, 'CASH', 1000000, 'COP', :now, :now)`,
          { id, saleId, now },
        );
      await payment('pay-sale', 'sale-1');
      await payment('pay-loose', null);
    }

    test('los abonos de la venta se van con ella; los sueltos quedan', async () => {
      await seedSale();

      await db().query("DELETE FROM sales WHERE id = 'sale-1'");

      const left = await db().query<{ id: string }>('SELECT id FROM account_payments ORDER BY id');
      expect(left.map((row) => row.id)).toEqual(['pay-loose']);
    });

    test('conserva las restricciones de la tabla', async () => {
      await seedSale();

      await expect(
        db().query(
          `INSERT INTO account_payments (id, account_id, method, amount_minor, currency, created_at, updated_at)
           VALUES ('bad', 'acc-1', 'CASH', 0, 'COP', 'x', 'x')`,
        ),
      ).rejects.toThrow();
    });
  });
});

describe('migración 0002 de SQLite: conserva los índices de account_payments', () => {
  test('mismos índices y sin claves foráneas rotas', () => {
    const sqlite = memoryDb();

    const indexes = sqlite
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'account_payments' AND sql IS NOT NULL ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(indexes).toEqual(['account_payments_account_sale', 'account_payments_sale']);
    expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
    sqlite.close();
  });
});
