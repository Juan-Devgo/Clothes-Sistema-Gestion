import { describe, expect, test } from 'bun:test';
import { AUTH_CODE_MAX_ATTEMPTS, AuthCode } from '@/domain/auth/auth-code';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyCodeSchema,
} from '@/domain/auth/credentials';
import { passwordResetEmail, registrationApprovalEmail } from '@/domain/auth/emails';
import { PendingRegistration } from '@/domain/auth/pending-registration';
import { Session } from '@/domain/auth/session';
import { User } from '@/domain/auth/user';
import { ValidationError } from '@/domain/shared/errors';
import { parseOrThrow } from '@/domain/shared/validation';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const MINUTE = 60_000;

function fieldErrors(work: () => unknown) {
  try {
    work();
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('debió fallar la validación');
}

describe('credenciales', () => {
  const validRegister = {
    username: 'Vendedora Uno',
    email: '  Ana@Example.COM ',
    password: 'secreta-123',
    passwordConfirm: 'secreta-123',
  };

  test('registro normaliza el correo y recorta el nombre', () => {
    expect(parseOrThrow(registerSchema, { ...validRegister, username: '  Vendedora Uno  ' })).toEqual({
      username: 'Vendedora Uno',
      email: 'ana@example.com',
      password: 'secreta-123',
      passwordConfirm: 'secreta-123',
    });
  });

  test('registro usa los mensajes de la app anterior', () => {
    expect(
      fieldErrors(() =>
        parseOrThrow(registerSchema, {
          username: 'corto',
          email: 'no-es-correo',
          password: '1234567',
          passwordConfirm: '1234567',
        }),
      ),
    ).toEqual({
      username: ['El nombre debe tener al menos 8 caracteres'],
      email: ['Ingrese un correo electrónico válido'],
      password: ['La contraseña debe tener al menos 8 caracteres'],
    });
  });

  test('registro exige que las contraseñas coincidan', () => {
    expect(
      fieldErrors(() => parseOrThrow(registerSchema, { ...validRegister, passwordConfirm: 'otra-cosa' })),
    ).toEqual({ passwordConfirm: ['Las contraseñas no coinciden'] });
  });

  test('una contraseña larga es un error', () => {
    const long = 'x'.repeat(129);
    expect(fieldErrors(() => parseOrThrow(loginSchema, { email: 'a@b.co', password: long }))).toEqual({
      password: ['La contraseña es demasiado larga'],
    });
  });

  test('login sin campos', () => {
    expect(fieldErrors(() => parseOrThrow(loginSchema, {}))).toEqual({
      email: ['Ingrese un correo electrónico válido'],
      password: ['Campo requerido'],
    });
  });

  test('el código debe tener 4 dígitos', () => {
    expect(fieldErrors(() => parseOrThrow(verifyCodeSchema, { email: 'a@b.co', code: '12a4' }))).toEqual({
      code: ['El código debe contener solo números'],
    });
    expect(fieldErrors(() => parseOrThrow(verifyCodeSchema, { email: 'a@b.co', code: '123' }))).toEqual({
      code: ['El código debe tener 4 dígitos'],
    });
  });

  test('restablecer exige código y contraseñas que coincidan', () => {
    expect(
      fieldErrors(() =>
        parseOrThrow(resetPasswordSchema, {
          email: 'a@b.co',
          code: '1234',
          newPassword: 'nueva-clave',
          newPasswordConfirm: 'otra-clave',
        }),
      ),
    ).toEqual({ newPasswordConfirm: ['Las contraseñas no coinciden'] });
  });

  test('cambiar contraseña usa los mensajes de la contraseña actual', () => {
    expect(
      fieldErrors(() =>
        parseOrThrow(changePasswordSchema, {
          currentPassword: 'corta',
          password: 'nueva-clave',
          passwordConfirm: 'nueva-clave',
        }),
      ),
    ).toEqual({ currentPassword: ['La contraseña actual debe tener al menos 8 caracteres'] });
  });
});

describe('User', () => {
  const user = User.register({
    id: 'user-1',
    username: 'Vendedora Uno',
    email: 'ana@example.com',
    passwordHash: 'hash-1',
    now: NOW,
  });

  test('la versión pública no expone el hash', () => {
    expect(user.toPublic()).toEqual({
      id: 'user-1',
      username: 'Vendedora Uno',
      email: 'ana@example.com',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
    expect(JSON.stringify(user.toPublic())).not.toContain('hash-1');
  });

  test('cambiar la contraseña devuelve otro usuario y actualiza la fecha', () => {
    const later = new Date(NOW.getTime() + MINUTE);
    const changed = user.withPasswordHash('hash-2', later);

    expect(changed.passwordHash).toBe('hash-2');
    expect(changed.toSnapshot().updatedAt).toBe(later.toISOString());
    expect(user.passwordHash).toBe('hash-1');
  });

  test('restore conserva el snapshot', () => {
    expect(User.restore(user.toSnapshot()).toSnapshot()).toEqual(user.toSnapshot());
  });
});

describe('AuthCode', () => {
  const issue = () =>
    AuthCode.issue({ id: 'code-1', email: 'ana@example.com', purpose: 'REGISTER', codeHash: 'h', now: NOW });

  test('vence a los 15 minutos', () => {
    const code = issue();
    expect(code.isUsable(new Date(NOW.getTime() + 14 * MINUTE))).toBe(true);
    expect(code.isUsable(new Date(NOW.getTime() + 15 * MINUTE))).toBe(false);
  });

  test('se agota tras los intentos fallidos permitidos', () => {
    let code = issue();
    for (let i = 1; i < AUTH_CODE_MAX_ATTEMPTS; i++) code = code.withFailedAttempt();
    expect(code.isUsable(NOW)).toBe(true);

    code = code.withFailedAttempt();
    expect(code.toSnapshot().attempts).toBe(AUTH_CODE_MAX_ATTEMPTS);
    expect(code.isUsable(NOW)).toBe(false);
  });

  test('usado no sirve de nuevo', () => {
    const used = issue().markUsed(NOW);
    expect(used.toSnapshot().usedAt).toBe(NOW.toISOString());
    expect(used.isUsable(NOW)).toBe(false);
  });
});

describe('Session', () => {
  test('vence según su duración', () => {
    const session = Session.start({ id: 's-1', userId: 'u-1', tokenHash: 't', now: NOW, ttlMs: 60 * MINUTE });

    expect(session.expiresAt).toBe(new Date(NOW.getTime() + 60 * MINUTE).toISOString());
    expect(session.isExpired(new Date(NOW.getTime() + 59 * MINUTE))).toBe(false);
    expect(session.isExpired(new Date(NOW.getTime() + 60 * MINUTE))).toBe(true);
    expect(Session.restore(session.toSnapshot()).toSnapshot()).toEqual(session.toSnapshot());
  });
});

describe('PendingRegistration', () => {
  test('vence junto con el código y se convierte en usuario', () => {
    const pending = PendingRegistration.create({
      id: 'p-1',
      username: 'Vendedora Uno',
      email: 'ana@example.com',
      passwordHash: 'hash-1',
      now: NOW,
    });

    expect(pending.isExpired(new Date(NOW.getTime() + 14 * MINUTE))).toBe(false);
    expect(pending.isExpired(new Date(NOW.getTime() + 15 * MINUTE))).toBe(true);

    const later = new Date(NOW.getTime() + MINUTE);
    expect(pending.toUser('user-1', later).toSnapshot()).toEqual({
      id: 'user-1',
      username: 'Vendedora Uno',
      email: 'ana@example.com',
      passwordHash: 'hash-1',
      createdAt: later.toISOString(),
      updatedAt: later.toISOString(),
    });
  });
});

describe('correos', () => {
  test('la aprobación de registro va al administrador con el código', () => {
    const message = registrationApprovalEmail({
      to: 'admin@example.com',
      username: 'Vendedora Uno',
      email: 'ana@example.com',
      code: '0420',
    });

    expect(message.to).toBe('admin@example.com');
    expect(message.subject).toBe('Vendedora Uno está intentando registrarse | Clothes Saldos Americanos');
    expect(message.text).toContain('Código: 0420');
    expect(message.html).toContain('<strong>0420</strong>');
  });

  test('el restablecimiento va al usuario con el código', () => {
    const message = passwordResetEmail({ to: 'ana@example.com', username: 'Vendedora Uno', code: '1234' });

    expect(message.to).toBe('ana@example.com');
    expect(message.subject).toBe('Cambia tu contraseña | Clothes Saldos Americanos');
    expect(message.text).toContain('Código: 1234');
  });

  test('escapa el HTML de los datos del usuario', () => {
    const message = registrationApprovalEmail({
      to: 'admin@example.com',
      username: '<img src=x onerror=alert(1)>',
      email: 'ana@example.com',
      code: '0420',
    });

    expect(message.html).not.toContain('<img');
    expect(message.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
