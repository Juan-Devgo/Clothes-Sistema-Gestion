import { AuthCode } from '@/domain/auth/auth-code';
import { registerSchema, verifyCodeSchema, type RegisterInput, type VerifyCodeInput } from '@/domain/auth/credentials';
import { registrationApprovalEmail } from '@/domain/auth/emails';
import { PendingRegistration } from '@/domain/auth/pending-registration';
import type { PublicUser } from '@/domain/auth/user';
import { ExternalServiceError } from '@/domain/shared/errors';
import { parseOrThrow } from '@/domain/shared/validation';
import type { AuthDeps } from './auth-deps';
import { CodeVerifier } from './code-verifier';
import {
  emailAlreadyRegistered,
  invalidCode,
  tooManyAttempts,
  usernameTaken,
  withUserConflicts,
} from './errors';

export interface RegistrationRequested {
  email: string;
  /** Hasta cuándo sirve el código */
  expiresAt: string;
}

/**
 * Paso 1 del registro: guarda la solicitud (solo el hash de la contraseña) y le
 * envía al administrador el código que la aprueba.
 */
export class RequestRegistration {
  constructor(private readonly deps: AuthDeps) {}

  async execute(input: RegisterInput): Promise<RegistrationRequested> {
    const { username, email, password } = parseOrThrow(registerSchema, input);
    const { users, pending, codes, hasher, secrets, digest, mailer, limiter, tx, ids, clock, config } = this.deps;

    if (!limiter.consume(`register:${email}`)) throw tooManyAttempts();
    if (await users.findByEmail(email)) throw emailAlreadyRegistered();
    if (await users.existsByUsername(username)) throw usernameTaken();

    const passwordHash = await hasher.hash(password);
    const code = secrets.verificationCode();
    const now = clock.now();
    const authCode = AuthCode.issue({ id: ids.next(), email, purpose: 'REGISTER', codeHash: digest.digest(code), now });

    await tx.run(async () => {
      await pending.save(PendingRegistration.create({ id: ids.next(), username, email, passwordHash, now }));
      await codes.revokeUnused(email, 'REGISTER', now);
      await codes.save(authCode);
    });

    try {
      await mailer.send(registrationApprovalEmail({ to: config.adminEmail, username, email, code }));
    } catch (error) {
      // Nadie recibió el código: que no quede uno vivo.
      await codes.revokeUnused(email, 'REGISTER', clock.now());
      throw new ExternalServiceError('Error enviando el correo de verificación.', { cause: error });
    }

    return { email, expiresAt: authCode.expiresAt };
  }
}

/** Paso 2: con el código del administrador, la solicitud se convierte en usuario */
export class VerifyRegistration {
  private readonly verifier: CodeVerifier;

  constructor(private readonly deps: AuthDeps) {
    this.verifier = new CodeVerifier(deps);
  }

  async execute(input: VerifyCodeInput): Promise<PublicUser> {
    const { email, code } = parseOrThrow(verifyCodeSchema, input);
    const { pending, users, tx, ids, clock } = this.deps;

    const request = await pending.findByEmail(email);
    if (!request || request.isExpired(clock.now())) throw invalidCode();

    const record = await this.verifier.check(email, 'REGISTER', code);
    const now = clock.now();
    const user = request.toUser(ids.next(), now);

    await tx.run(async () => {
      // Entre `check` y aquí hubo `await`: el código se gasta solo si sigue sin gastar
      await this.verifier.spend(record, now);
      await withUserConflicts(() => users.save(user));
      await pending.deleteByEmail(email);
    });

    return user.toPublic();
  }
}
