import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { AuthCode } from '@/domain/auth/auth-code';
import { PendingRegistration } from '@/domain/auth/pending-registration';
import { Session } from '@/domain/auth/session';
import { User } from '@/domain/auth/user';
import { DuplicateKeyError } from '@/domain/shared/errors';
import { AuthCodeDao } from '@/infrastructure/persistence/sqlite/dao/auth-code-dao';
import { PendingRegistrationDao } from '@/infrastructure/persistence/sqlite/dao/pending-registration-dao';
import { SessionDao } from '@/infrastructure/persistence/sqlite/dao/session-dao';
import { UserDao } from '@/infrastructure/persistence/sqlite/dao/user-dao';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';
import { SqliteAuthCodeRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-auth-code-repository';
import { SqlitePendingRegistrationRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-pending-registration-repository';
import { SqliteSessionRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-session-repository';
import { SqliteUserRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-user-repository';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-01T15:05:00.000Z');

let db: Database;

beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db);
});

const aUser = (overrides: Partial<{ id: string; username: string; email: string }> = {}) =>
  User.register({
    id: overrides.id ?? 'user-1',
    username: overrides.username ?? 'Vendedora Uno',
    email: overrides.email ?? 'ana@example.com',
    passwordHash: 'hash-1',
    now: NOW,
  });

describe('SqliteUserRepository', () => {
  test('inserta, busca por correo sin importar mayúsculas y actualiza', () => {
    const users = new SqliteUserRepository(new UserDao(db));
    users.save(aUser());

    expect(users.findByEmail('ANA@example.com')?.id).toBe('user-1');
    expect(users.existsByUsername('Vendedora Uno')).toBe(true);
    expect(users.existsByUsername('Otra')).toBe(false);

    users.save(users.findById('user-1')!.withPasswordHash('hash-2', LATER));
    const stored = users.findById('user-1')!.toSnapshot();
    expect(stored.passwordHash).toBe('hash-2');
    expect(stored.createdAt).toBe(NOW.toISOString());
    expect(stored.updatedAt).toBe(LATER.toISOString());
  });

  test('correo o nombre repetido es DuplicateKeyError con el campo', () => {
    const users = new SqliteUserRepository(new UserDao(db));
    users.save(aUser());

    const emailError = (() => {
      try {
        users.save(aUser({ id: 'user-2', username: 'Otra Persona', email: 'ANA@example.com' }));
      } catch (error) {
        return error;
      }
    })();
    expect(emailError).toBeInstanceOf(DuplicateKeyError);
    expect((emailError as DuplicateKeyError).fields).toEqual(['email']);

    expect(() => users.save(aUser({ id: 'user-3', email: 'otra@example.com' }))).toThrow(DuplicateKeyError);
  });
});

describe('SqliteSessionRepository', () => {
  test('busca por hash del token y borra por token o por usuario', () => {
    new SqliteUserRepository(new UserDao(db)).save(aUser());
    const sessions = new SqliteSessionRepository(new SessionDao(db));
    const start = (id: string) => Session.start({ id, userId: 'user-1', tokenHash: `hash-${id}`, now: NOW, ttlMs: 1000 });

    sessions.save(start('s-1'));
    sessions.save(start('s-2'));
    sessions.save(start('s-3'));

    expect(sessions.findByTokenHash('hash-s-1')?.toSnapshot()).toEqual(start('s-1').toSnapshot());

    sessions.deleteByTokenHash('hash-s-1');
    expect(sessions.findByTokenHash('hash-s-1')).toBeNull();

    expect(sessions.deleteByUser('user-1', 's-3')).toBe(1);
    expect(sessions.findByTokenHash('hash-s-3')).not.toBeNull();
    expect(sessions.deleteByUser('user-1')).toBe(1);
  });

  test('borrar el usuario borra sus sesiones', () => {
    new SqliteUserRepository(new UserDao(db)).save(aUser());
    const sessions = new SqliteSessionRepository(new SessionDao(db));
    sessions.save(Session.start({ id: 's-1', userId: 'user-1', tokenHash: 'h', now: NOW, ttlMs: 1000 }));

    db.run("DELETE FROM users WHERE id = 'user-1'");
    expect(sessions.findByTokenHash('h')).toBeNull();
  });
});

describe('SqliteAuthCodeRepository', () => {
  const issue = (id: string, now = NOW) =>
    AuthCode.issue({ id, email: 'ana@example.com', purpose: 'REGISTER', codeHash: `h-${id}`, now });

  test('devuelve el último sin usar del propósito y guarda los intentos', () => {
    const codes = new SqliteAuthCodeRepository(new AuthCodeDao(db));
    codes.save(issue('c-1'));
    codes.save(issue('c-2', LATER));
    codes.save(
      AuthCode.issue({ id: 'c-3', email: 'ana@example.com', purpose: 'RESET_PASSWORD', codeHash: 'h', now: LATER }),
    );

    const latest = codes.findLatestUnused('ANA@example.com', 'REGISTER');
    expect(latest?.id).toBe('c-2');

    codes.save(latest!.withFailedAttempt());
    expect(codes.findLatestUnused('ana@example.com', 'REGISTER')?.toSnapshot().attempts).toBe(1);
  });

  test('revokeUnused deja inservibles solo los del propósito', () => {
    const codes = new SqliteAuthCodeRepository(new AuthCodeDao(db));
    codes.save(issue('c-1'));
    codes.save(
      AuthCode.issue({ id: 'c-2', email: 'ana@example.com', purpose: 'RESET_PASSWORD', codeHash: 'h', now: NOW }),
    );

    codes.revokeUnused('ana@example.com', 'REGISTER', LATER);

    expect(codes.findLatestUnused('ana@example.com', 'REGISTER')).toBeNull();
    expect(codes.findLatestUnused('ana@example.com', 'RESET_PASSWORD')?.id).toBe('c-2');
  });
});

describe('SqlitePendingRegistrationRepository', () => {
  test('una nueva solicitud con el mismo correo reemplaza la anterior', () => {
    const pending = new SqlitePendingRegistrationRepository(new PendingRegistrationDao(db));
    const create = (id: string, username: string) =>
      PendingRegistration.create({ id, username, email: 'ana@example.com', passwordHash: 'h', now: NOW });

    pending.save(create('p-1', 'Vendedora Uno'));
    pending.save(create('p-2', 'Vendedora Dos'));

    expect(pending.findByEmail('ANA@example.com')?.toSnapshot()).toEqual(create('p-2', 'Vendedora Dos').toSnapshot());

    pending.deleteByEmail('ana@example.com');
    expect(pending.findByEmail('ana@example.com')).toBeNull();
  });
});

describe('migración 0002: borrar una venta borra sus abonos', () => {
  function seedSale() {
    db.run(`INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at)
            VALUES ('cus-1', 'Ana', 'Pérez', '3000000000', '${NOW.toISOString()}', '${NOW.toISOString()}')`);
    db.run(`INSERT INTO accounts (id, customer_id, created_at, updated_at)
            VALUES ('acc-1', 'cus-1', '${NOW.toISOString()}', '${NOW.toISOString()}')`);
    db.run(`INSERT INTO sales (id, customer_id, method, state, currency, created_at, updated_at)
            VALUES ('sale-1', 'cus-1', 'CASH', 'CREDIT', 'COP', '${NOW.toISOString()}', '${NOW.toISOString()}')`);
    const payment = (id: string, saleId: string | null) =>
      db.run(
        `INSERT INTO account_payments (id, account_id, sale_id, method, amount_minor, currency, created_at, updated_at)
         VALUES (?, 'acc-1', ?, 'CASH', 1000000, 'COP', ?, ?)`,
        [id, saleId, NOW.toISOString(), NOW.toISOString()],
      );
    payment('pay-sale', 'sale-1');
    payment('pay-loose', null);
  }

  test('los abonos de la venta se van con ella; los sueltos quedan', () => {
    seedSale();

    db.run("DELETE FROM sales WHERE id = 'sale-1'");

    const left = db.query<{ id: string }, []>('SELECT id FROM account_payments ORDER BY id').all();
    expect(left.map((row) => row.id)).toEqual(['pay-loose']);
  });

  test('conserva las restricciones e índices de la tabla', () => {
    seedSale();

    expect(() =>
      db.run(
        `INSERT INTO account_payments (id, account_id, method, amount_minor, currency, created_at, updated_at)
         VALUES ('bad', 'acc-1', 'CASH', 0, 'COP', 'x', 'x')`,
      ),
    ).toThrow();

    const indexes = db
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'account_payments' AND sql IS NOT NULL ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(indexes).toEqual(['account_payments_account_sale', 'account_payments_sale']);
    expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
