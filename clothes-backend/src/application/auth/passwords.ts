import { AuthCode } from '@/domain/auth/auth-code';
import {
  changePasswordSchema,
  emailSchema,
  resetPasswordSchema,
  verifyCodeSchema,
  type ChangePasswordInput,
  type EmailInput,
  type ResetPasswordInput,
  type VerifyCodeInput,
} from '@/domain/auth/credentials';
import { passwordResetEmail } from '@/domain/auth/emails';
import { ExternalServiceError } from '@/domain/shared/errors';
import { parseOrThrow } from '@/domain/shared/validation';
import type { AuthContext, AuthDeps } from './auth-deps';
import { CodeVerifier } from './code-verifier';
import { invalidCode, noSession, tooManyAttempts, wrongCurrentPassword } from './errors';

/**
 * Paso 1 de la recuperación: envía un código al correo. Responde lo mismo
 * exista o no el usuario, para no revelar qué correos están registrados.
 */
export class RequestPasswordReset {
  constructor(private readonly deps: AuthDeps) {}

  async execute(input: EmailInput): Promise<{ email: string }> {
    const { email } = parseOrThrow(emailSchema, input);
    const { users, codes, secrets, digest, mailer, limiter, tx, ids, clock } = this.deps;

    if (!limiter.consume(`reset:${email}`)) throw tooManyAttempts();

    const user = await users.findByEmail(email);
    if (!user) return { email };

    const code = secrets.verificationCode();
    const now = clock.now();
    await tx.run(async () => {
      await codes.revokeUnused(email, 'RESET_PASSWORD', now);
      await codes.save(
        AuthCode.issue({ id: ids.next(), email, purpose: 'RESET_PASSWORD', codeHash: digest.digest(code), now }),
      );
    });

    try {
      await mailer.send(passwordResetEmail({ to: user.email, username: user.username, code }));
    } catch (error) {
      await codes.revokeUnused(email, 'RESET_PASSWORD', clock.now());
      throw new ExternalServiceError('Error enviando el correo de reseteo de contraseña.', { cause: error });
    }

    return { email };
  }
}

/** Paso 2: confirma el código sin gastarlo, para pasar a la pantalla de la clave nueva */
export class VerifyPasswordResetCode {
  private readonly verifier: CodeVerifier;

  constructor(deps: AuthDeps) {
    this.verifier = new CodeVerifier(deps);
  }

  async execute(input: VerifyCodeInput): Promise<void> {
    const { email, code } = parseOrThrow(verifyCodeSchema, input);
    await this.verifier.check(email, 'RESET_PASSWORD', code);
  }
}

/** Paso 3: con el código, cambia la contraseña y cierra todas las sesiones */
export class ResetPassword {
  private readonly verifier: CodeVerifier;

  constructor(private readonly deps: AuthDeps) {
    this.verifier = new CodeVerifier(deps);
  }

  async execute(input: ResetPasswordInput): Promise<void> {
    const { email, code, newPassword } = parseOrThrow(resetPasswordSchema, input);
    const { users, sessions, hasher, tx, clock } = this.deps;

    // El hash va primero: así hay menos tiempo entre comprobar y gastar el código.
    const passwordHash = await hasher.hash(newPassword);

    const user = await users.findByEmail(email);
    if (!user) throw invalidCode();
    const record = await this.verifier.check(email, 'RESET_PASSWORD', code);
    const now = clock.now();

    // Entre `check` y aquí hay `await`: dentro de la transacción el código se
    // gasta solo si sigue sin gastar, o dos peticiones con el mismo pasarían ambas.
    await tx.run(async () => {
      await this.verifier.spend(record, now);
      await users.save(user.withPasswordHash(passwordHash, now));
      await sessions.deleteByUser(user.id);
    });
  }
}

/** Con sesión: exige la contraseña actual y cierra las demás sesiones */
export class ChangePassword {
  constructor(private readonly deps: AuthDeps) {}

  async execute(auth: AuthContext, input: ChangePasswordInput): Promise<void> {
    const { currentPassword, password } = parseOrThrow(changePasswordSchema, input);
    const { users, sessions, hasher, limiter, tx, clock } = this.deps;

    const user = await users.findById(auth.user.id);
    if (!user) throw noSession();

    const attemptsKey = `change-password:${user.id}`;
    if (!limiter.consume(attemptsKey)) throw tooManyAttempts();
    if (!(await hasher.verify(currentPassword, user.passwordHash))) throw wrongCurrentPassword();
    limiter.reset(attemptsKey);

    const passwordHash = await hasher.hash(password);
    const now = clock.now();

    await tx.run(async () => {
      await users.save(user.withPasswordHash(passwordHash, now));
      await sessions.deleteByUser(user.id, auth.sessionId);
    });
  }
}
