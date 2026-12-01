import type { AuthCodeRepository, PendingRegistrationRepository, SessionRepository, UserRepository } from '@/domain/auth/auth-repositories';
import type { PasswordHasher, SecretDigest, SecretGenerator } from '@/domain/auth/auth-ports';
import { AuthCode, type AuthCodePurpose, type AuthCodeSnapshot } from '@/domain/auth/auth-code';
import { PendingRegistration, type PendingRegistrationSnapshot } from '@/domain/auth/pending-registration';
import { Session, type SessionSnapshot } from '@/domain/auth/session';
import { User, type UserSnapshot } from '@/domain/auth/user';
import { DuplicateKeyError } from '@/domain/shared/errors';
import type { EmailMessage, Mailer, RateLimiter, TransactionRunner } from '@/domain/shared/ports';

/** Mismas reglas de unicidad que la tabla `users` */
export class InMemoryUserRepository implements UserRepository {
  readonly rows = new Map<string, UserSnapshot>();

  save(user: User): void {
    const snapshot = user.toSnapshot();
    for (const other of this.rows.values()) {
      if (other.id === snapshot.id) continue;
      if (other.email === snapshot.email) throw new DuplicateKeyError(['email']);
      if (other.username === snapshot.username) throw new DuplicateKeyError(['username']);
    }
    this.rows.set(snapshot.id, snapshot);
  }

  findById(id: string): User | null {
    const row = this.rows.get(id);
    return row ? User.restore(row) : null;
  }

  findByEmail(email: string): User | null {
    const row = [...this.rows.values()].find((u) => u.email === email.toLowerCase());
    return row ? User.restore(row) : null;
  }

  existsByUsername(username: string): boolean {
    return [...this.rows.values()].some((u) => u.username === username);
  }
}

export class InMemorySessionRepository implements SessionRepository {
  readonly rows = new Map<string, SessionSnapshot>();

  save(session: Session): void {
    this.rows.set(session.id, session.toSnapshot());
  }

  findByTokenHash(tokenHash: string): Session | null {
    const row = [...this.rows.values()].find((s) => s.tokenHash === tokenHash);
    return row ? Session.restore(row) : null;
  }

  deleteByTokenHash(tokenHash: string): void {
    for (const [id, row] of this.rows) if (row.tokenHash === tokenHash) this.rows.delete(id);
  }

  deleteByUser(userId: string, exceptSessionId?: string): number {
    let count = 0;
    for (const [id, row] of this.rows) {
      if (row.userId === userId && id !== exceptSessionId) {
        this.rows.delete(id);
        count++;
      }
    }
    return count;
  }
}

export class InMemoryAuthCodeRepository implements AuthCodeRepository {
  readonly rows = new Map<string, AuthCodeSnapshot>();

  save(code: AuthCode): void {
    this.rows.set(code.id, code.toSnapshot());
  }

  findLatestUnused(email: string, purpose: AuthCodePurpose): AuthCode | null {
    const rows = [...this.rows.values()]
      .filter((c) => c.email === email && c.purpose === purpose && c.usedAt === null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return rows[0] ? AuthCode.restore(rows[0]) : null;
  }

  revokeUnused(email: string, purpose: AuthCodePurpose, now: Date): void {
    for (const row of this.rows.values()) {
      if (row.email === email && row.purpose === purpose && row.usedAt === null) {
        row.usedAt = now.toISOString();
      }
    }
  }
}

export class InMemoryPendingRegistrationRepository implements PendingRegistrationRepository {
  readonly rows = new Map<string, PendingRegistrationSnapshot>();

  save(pending: PendingRegistration): void {
    const snapshot = pending.toSnapshot();
    this.rows.set(snapshot.email, snapshot);
  }

  findByEmail(email: string): PendingRegistration | null {
    const row = this.rows.get(email);
    return row ? PendingRegistration.restore(row) : null;
  }

  deleteByEmail(email: string): void {
    this.rows.delete(email);
  }
}

/** Hash legible para los tests. `legacy:` hace de bcrypt: válido pero a migrar. */
export class FakePasswordHasher implements PasswordHasher {
  hashed: string[] = [];

  async hash(plain: string): Promise<string> {
    this.hashed.push(plain);
    return `hashed:${plain}`;
  }

  async verify(plain: string, hash: string): Promise<boolean> {
    return hash === `hashed:${plain}` || hash === `legacy:${plain}`;
  }

  needsRehash(hash: string): boolean {
    return !hash.startsWith('hashed:');
  }
}

export class FakeSecrets implements SecretGenerator, SecretDigest {
  private tokens = 0;
  codes: string[] = [];

  sessionToken(): string {
    return `token-${++this.tokens}`;
  }

  verificationCode(): string {
    const code = String(1000 + this.codes.length);
    this.codes.push(code);
    return code;
  }

  digest(secret: string): string {
    return `digest(${secret})`;
  }

  matches(secret: string, digest: string): boolean {
    return this.digest(secret) === digest;
  }

  get lastCode(): string {
    const code = this.codes.at(-1);
    if (!code) throw new Error('no se generó ningún código');
    return code;
  }
}

export class FakeMailer implements Mailer {
  sent: EmailMessage[] = [];
  failNext = false;

  async send(message: EmailMessage): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('SMTP caído');
    }
    this.sent.push(message);
  }
}

/** Límite fijo por clave, sin ventana de tiempo */
export class FakeRateLimiter implements RateLimiter {
  readonly hits = new Map<string, number>();

  constructor(private readonly limit = 5) {}

  consume(key: string): boolean {
    const count = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, count);
    return count <= this.limit;
  }

  reset(key: string): void {
    this.hits.delete(key);
  }
}

/** Sin base real: ejecuta y ya. Los tests de rollback usan SQLite. */
export class DirectTransactionRunner implements TransactionRunner {
  run<T>(work: () => T): T {
    return work();
  }
}
