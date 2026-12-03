import { beforeEach, describe, expect, test } from 'bun:test';
import { buildAuthUseCases, type AuthUseCases } from '@/application/auth/auth-use-cases';
import { User } from '@/domain/auth/user';
import {
  ConflictError,
  ExternalServiceError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '@/domain/shared/errors';
import {
  DirectTransactionRunner,
  FakeMailer,
  FakePasswordHasher,
  FakeRateLimiter,
  FakeSecrets,
  InMemoryAuthCodeRepository,
  InMemoryPendingRegistrationRepository,
  InMemorySessionRepository,
  InMemoryUserRepository,
} from '../support/auth-fakes';
import { FixedClock, SequentialIds } from '../support/fakes';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let users: InMemoryUserRepository;
let sessions: InMemorySessionRepository;
let codes: InMemoryAuthCodeRepository;
let pending: InMemoryPendingRegistrationRepository;
let hasher: FakePasswordHasher;
let secrets: FakeSecrets;
let mailer: FakeMailer;
let limiter: FakeRateLimiter;
let clock: FixedClock;
let auth: AuthUseCases;

beforeEach(() => {
  users = new InMemoryUserRepository();
  sessions = new InMemorySessionRepository();
  codes = new InMemoryAuthCodeRepository();
  pending = new InMemoryPendingRegistrationRepository();
  hasher = new FakePasswordHasher();
  secrets = new FakeSecrets();
  mailer = new FakeMailer();
  limiter = new FakeRateLimiter(5);
  clock = new FixedClock();
  auth = buildAuthUseCases({
    users,
    sessions,
    codes,
    pending,
    hasher,
    secrets,
    digest: secrets,
    mailer,
    limiter,
    tx: new DirectTransactionRunner(),
    ids: new SequentialIds(),
    clock,
    config: { adminEmail: 'admin@example.com', sessionTtlMs: 24 * HOUR },
  });
});

const registration = {
  username: 'Vendedora Uno',
  email: 'Ana@Example.com',
  password: 'secreta-123',
  passwordConfirm: 'secreta-123',
};

async function seedUser(passwordHash = 'hashed:secreta-123') {
  const user = User.register({
    id: 'user-1',
    username: 'Vendedora Uno',
    email: 'ana@example.com',
    passwordHash,
    now: clock.now(),
  });
  await users.save(user);
  return user;
}

async function rejection(promise: Promise<unknown> | (() => unknown)): Promise<unknown> {
  try {
    await (typeof promise === 'function' ? promise() : promise);
  } catch (error) {
    return error;
  }
  throw new Error('debió fallar');
}

describe('registro con aprobación del administrador', () => {
  test('guarda solo el hash y le envía el código al administrador', async () => {
    const result = await auth.register.execute(registration);

    expect(result).toEqual({
      email: 'ana@example.com',
      expiresAt: new Date(clock.now().getTime() + 15 * MINUTE).toISOString(),
    });
    expect((await pending.findByEmail('ana@example.com'))?.toSnapshot().passwordHash).toBe('hashed:secreta-123');
    expect(JSON.stringify([...pending.rows.values()])).not.toContain('"secreta-123"');
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.to).toBe('admin@example.com');
    expect(mailer.sent[0]?.text).toContain(`Código: ${secrets.lastCode}`);
    expect(users.rows.size).toBe(0);
  });

  test('con el código correcto crea el usuario y limpia el registro pendiente', async () => {
    await auth.register.execute(registration);

    const user = await auth.verifyRegistration.execute({ email: 'ana@example.com', code: secrets.lastCode });

    expect(user).toMatchObject({ username: 'Vendedora Uno', email: 'ana@example.com' });
    expect(user).not.toHaveProperty('passwordHash');
    expect((await users.findByEmail('ana@example.com'))?.passwordHash).toBe('hashed:secreta-123');
    expect(pending.rows.size).toBe(0);
  });

  test('el código no se puede usar dos veces', async () => {
    await auth.register.execute(registration);
    const code = secrets.lastCode;
    await auth.verifyRegistration.execute({ email: 'ana@example.com', code });

    const error = await rejection(() => auth.verifyRegistration.execute({ email: 'ana@example.com', code }));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('Código inválido o expirado.');
  });

  test('un código incorrecto cuenta intentos hasta agotarse', async () => {
    await auth.register.execute(registration);
    const good = secrets.lastCode;

    for (let i = 0; i < 5; i++) {
      const error = await rejection(() => auth.verifyRegistration.execute({ email: 'ana@example.com', code: '9999' }));
      expect((error as ValidationError).fieldErrors).toEqual({ code: ['Código inválido o expirado.'] });
    }

    // Agotado: ni el código bueno sirve ya
    expect(await rejection(() => auth.verifyRegistration.execute({ email: 'ana@example.com', code: good }))).toBeInstanceOf(
      ValidationError,
    );
  });

  test('el código vence a los 15 minutos', async () => {
    await auth.register.execute(registration);
    clock.advance(15 * MINUTE);

    expect(
      await rejection(() => auth.verifyRegistration.execute({ email: 'ana@example.com', code: secrets.lastCode })),
    ).toBeInstanceOf(ValidationError);
  });

  test('pedir otro registro invalida el código anterior', async () => {
    await auth.register.execute(registration);
    const first = secrets.lastCode;
    clock.advance(MINUTE);
    await auth.register.execute(registration);

    expect(await rejection(() => auth.verifyRegistration.execute({ email: 'ana@example.com', code: first }))).toBeInstanceOf(
      ValidationError,
    );
    expect((await auth.verifyRegistration.execute({ email: 'ana@example.com', code: secrets.lastCode })).email).toBe(
      'ana@example.com',
    );
  });

  test('si otro registro con el mismo correo o nombre se aprobó antes, es un conflicto', async () => {
    await auth.register.execute(registration);
    await seedUser();

    const error = await rejection(() =>
      auth.verifyRegistration.execute({ email: 'ana@example.com', code: secrets.lastCode }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe('El correo electrónico ya está registrado.');
  });

  test('un correo ya registrado es un conflicto', async () => {
    await seedUser();
    const error = await rejection(auth.register.execute(registration));

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe('El correo electrónico ya está registrado.');
    expect(mailer.sent).toHaveLength(0);
  });

  test('un nombre de usuario ya usado es un conflicto', async () => {
    await seedUser();
    const error = await rejection(auth.register.execute({ ...registration, email: 'otra@example.com' }));

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe('El nombre de usuario ya está en uso.');
  });

  test('si el correo no sale, avisa y el código queda inservible', async () => {
    mailer.failNext = true;
    const error = await rejection(auth.register.execute(registration));

    expect(error).toBeInstanceOf(ExternalServiceError);
    expect((error as Error).message).toBe('Error enviando el correo de verificación.');
    expect(await codes.findLatestUnused('ana@example.com', 'REGISTER')).toBeNull();
  });

  test('datos inválidos no llegan a guardar nada', async () => {
    expect(await rejection(auth.register.execute({ ...registration, email: 'x' }))).toBeInstanceOf(ValidationError);
    expect(pending.rows.size).toBe(0);
    expect(hasher.hashed).toHaveLength(0);
  });

  test('limita las solicitudes por correo', async () => {
    for (let i = 0; i < 5; i++) await auth.register.execute(registration);
    expect(await rejection(auth.register.execute(registration))).toBeInstanceOf(TooManyRequestsError);
  });
});

describe('login y sesiones', () => {
  test('con credenciales correctas abre una sesión que guarda solo el hash del token', async () => {
    await seedUser();
    const result = await auth.login.execute({ email: 'ANA@example.com', password: 'secreta-123' });

    expect(result.token).toBe('token-1');
    expect(result.expiresAt).toBe(new Date(clock.now().getTime() + 24 * HOUR).toISOString());
    expect(result.user.email).toBe('ana@example.com');
    expect([...sessions.rows.values()][0]?.tokenHash).toBe('digest(token-1)');
  });

  test('contraseña incorrecta y correo desconocido dan el mismo error', async () => {
    await seedUser();
    const wrong = await rejection(auth.login.execute({ email: 'ana@example.com', password: 'otra-clave' }));
    const unknown = await rejection(auth.login.execute({ email: 'nadie@example.com', password: 'secreta-123' }));

    for (const error of [wrong, unknown]) {
      expect(error).toBeInstanceOf(UnauthorizedError);
      expect((error as Error).message).toBe('Correo o contraseña incorrectos.');
    }
    expect(sessions.rows.size).toBe(0);
  });

  test('un hash heredado (bcrypt) se migra al iniciar sesión', async () => {
    await seedUser('legacy:secreta-123');
    await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });

    expect((await users.findById('user-1'))?.passwordHash).toBe('hashed:secreta-123');
  });

  test('bloquea tras varios intentos fallidos y un acierto reinicia la cuenta', async () => {
    await seedUser();
    for (let i = 0; i < 4; i++) await rejection(auth.login.execute({ email: 'ana@example.com', password: 'otra-clave' }));
    await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });

    for (let i = 0; i < 5; i++) await rejection(auth.login.execute({ email: 'ana@example.com', password: 'otra-clave' }));
    expect(await rejection(auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' }))).toBeInstanceOf(
      TooManyRequestsError,
    );
  });

  test('authenticate devuelve el usuario de la sesión', async () => {
    await seedUser();
    const { token } = await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });

    const context = await auth.authenticate.execute(token);
    expect(context.user.id).toBe('user-1');
    expect(context.sessionId).toBe([...sessions.rows.keys()][0]!);
  });

  test('sin token, con token desconocido o vencido no hay sesión', async () => {
    await seedUser();
    const { token } = await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });

    for (const candidate of [undefined, '', 'token-falso']) {
      const error = await rejection(() => auth.authenticate.execute(candidate));
      expect(error).toBeInstanceOf(UnauthorizedError);
      expect((error as Error).message).toBe('No hay sesión activa.');
    }

    clock.advance(24 * HOUR);
    expect(await rejection(() => auth.authenticate.execute(token))).toBeInstanceOf(UnauthorizedError);
    expect(sessions.rows.size).toBe(0);
  });

  test('logout borra la sesión; sin token no hace nada', async () => {
    await seedUser();
    const { token } = await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });

    await auth.logout.execute(undefined);
    expect(sessions.rows.size).toBe(1);

    await auth.logout.execute(token);
    expect(sessions.rows.size).toBe(0);
  });
});

describe('recuperar contraseña', () => {
  test('envía el código al usuario', async () => {
    await seedUser();
    const result = await auth.requestPasswordReset.execute({ email: 'ana@example.com' });

    expect(result).toEqual({ email: 'ana@example.com' });
    expect(mailer.sent[0]?.to).toBe('ana@example.com');
    expect(mailer.sent[0]?.text).toContain(`Código: ${secrets.lastCode}`);
  });

  test('con un correo desconocido responde igual, sin enviar nada', async () => {
    const result = await auth.requestPasswordReset.execute({ email: 'nadie@example.com' });

    expect(result).toEqual({ email: 'nadie@example.com' });
    expect(mailer.sent).toHaveLength(0);
  });

  test('si el correo no sale, avisa', async () => {
    await seedUser();
    mailer.failNext = true;
    const error = await rejection(auth.requestPasswordReset.execute({ email: 'ana@example.com' }));

    expect(error).toBeInstanceOf(ExternalServiceError);
    expect((error as Error).message).toBe('Error enviando el correo de reseteo de contraseña.');
  });

  test('verificar el código no lo consume', async () => {
    await seedUser();
    await auth.requestPasswordReset.execute({ email: 'ana@example.com' });

    await auth.verifyPasswordResetCode.execute({ email: 'ana@example.com', code: secrets.lastCode });
    await auth.verifyPasswordResetCode.execute({ email: 'ana@example.com', code: secrets.lastCode });

    expect(
      await rejection(() => auth.verifyPasswordResetCode.execute({ email: 'ana@example.com', code: '0000' })),
    ).toBeInstanceOf(ValidationError);
  });

  test('restablecer cambia la contraseña, consume el código y cierra todas las sesiones', async () => {
    await seedUser();
    await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });
    await auth.requestPasswordReset.execute({ email: 'ana@example.com' });
    const code = secrets.lastCode;

    await auth.resetPassword.execute({
      email: 'ana@example.com',
      code,
      newPassword: 'nueva-clave',
      newPasswordConfirm: 'nueva-clave',
    });

    expect((await users.findById('user-1'))?.passwordHash).toBe('hashed:nueva-clave');
    expect(sessions.rows.size).toBe(0);
    expect(
      await rejection(
        auth.resetPassword.execute({ email: 'ana@example.com', code, newPassword: 'otra-clave', newPasswordConfirm: 'otra-clave' }),
      ),
    ).toBeInstanceOf(ValidationError);
  });

  test('un código de registro no sirve para restablecer', async () => {
    await auth.register.execute({ ...registration, email: 'nueva@example.com', username: 'Vendedora Dos' });
    await seedUser();

    expect(
      await rejection(
        auth.resetPassword.execute({
          email: 'nueva@example.com',
          code: secrets.lastCode,
          newPassword: 'nueva-clave',
          newPasswordConfirm: 'nueva-clave',
        }),
      ),
    ).toBeInstanceOf(ValidationError);
  });
});

describe('cambiar contraseña con sesión', () => {
  test('exige la contraseña actual y cierra las otras sesiones', async () => {
    await seedUser();
    await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });
    const current = await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });
    const context = await auth.authenticate.execute(current.token);

    await auth.changePassword.execute(context, {
      currentPassword: 'secreta-123',
      password: 'nueva-clave',
      passwordConfirm: 'nueva-clave',
    });

    expect((await users.findById('user-1'))?.passwordHash).toBe('hashed:nueva-clave');
    expect([...sessions.rows.keys()]).toEqual([context.sessionId]);
  });

  test('una contraseña actual incorrecta es un error del campo', async () => {
    await seedUser();
    const { token } = await auth.login.execute({ email: 'ana@example.com', password: 'secreta-123' });
    const context = await auth.authenticate.execute(token);

    const error = await rejection(
      auth.changePassword.execute(context, {
        currentPassword: 'no-es-esta',
        password: 'nueva-clave',
        passwordConfirm: 'nueva-clave',
      }),
    );

    expect((error as ValidationError).fieldErrors).toEqual({
      currentPassword: ['La contraseña actual es incorrecta.'],
    });
    expect((await users.findById('user-1'))?.passwordHash).toBe('hashed:secreta-123');
  });
});
