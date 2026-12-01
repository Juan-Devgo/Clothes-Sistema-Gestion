import { loginSchema, type LoginInput } from '@/domain/auth/credentials';
import { Session } from '@/domain/auth/session';
import type { PublicUser } from '@/domain/auth/user';
import { parseOrThrow } from '@/domain/shared/validation';
import type { AuthContext, AuthDeps } from './auth-deps';
import { invalidCredentials, noSession, tooManyAttempts } from './errors';

export interface LoginResult {
  /** Va en la cookie; en la base solo queda su hash */
  token: string;
  expiresAt: string;
  user: PublicUser;
}

export class Login {
  constructor(private readonly deps: AuthDeps) {}

  async execute(input: LoginInput): Promise<LoginResult> {
    const { email, password } = parseOrThrow(loginSchema, input);
    const { users, sessions, hasher, secrets, digest, limiter, tx, ids, clock, config } = this.deps;

    const attemptsKey = `login:${email}`;
    if (!limiter.consume(attemptsKey)) throw tooManyAttempts();

    let user = users.findByEmail(email);
    if (!user) {
      // Mismo costo que una verificación: el tiempo no revela si el correo existe.
      await hasher.hash(password);
      throw invalidCredentials();
    }
    if (!(await hasher.verify(password, user.passwordHash))) throw invalidCredentials();

    limiter.reset(attemptsKey);

    // Hash heredado (bcrypt de Strapi): se rehace con el algoritmo actual.
    const rehashed = hasher.needsRehash(user.passwordHash) ? await hasher.hash(password) : null;

    const token = secrets.sessionToken();
    const now = clock.now();
    const session = Session.start({
      id: ids.next(),
      userId: user.id,
      tokenHash: digest.digest(token),
      now,
      ttlMs: config.sessionTtlMs,
    });

    if (rehashed) user = user.withPasswordHash(rehashed, now);
    const current = user;
    tx.run(() => {
      if (rehashed) users.save(current);
      sessions.save(session);
    });

    return { token, expiresAt: session.expiresAt, user: current.toPublic() };
  }
}

/** Resuelve la sesión de la cookie. Una sesión vencida se borra al encontrarla. */
export class AuthenticateSession {
  constructor(private readonly deps: Pick<AuthDeps, 'users' | 'sessions' | 'digest' | 'clock'>) {}

  execute(token: string | undefined): AuthContext {
    if (!token) throw noSession();
    const { users, sessions, digest, clock } = this.deps;

    const tokenHash = digest.digest(token);
    const session = sessions.findByTokenHash(tokenHash);
    if (!session) throw noSession();

    if (session.isExpired(clock.now())) {
      sessions.deleteByTokenHash(tokenHash);
      throw noSession();
    }

    const user = users.findById(session.userId);
    if (!user) throw noSession();

    return { user: user.toPublic(), sessionId: session.id };
  }
}

export class Logout {
  constructor(private readonly deps: Pick<AuthDeps, 'sessions' | 'digest'>) {}

  execute(token: string | undefined): void {
    if (token) this.deps.sessions.deleteByTokenHash(this.deps.digest.digest(token));
  }
}
