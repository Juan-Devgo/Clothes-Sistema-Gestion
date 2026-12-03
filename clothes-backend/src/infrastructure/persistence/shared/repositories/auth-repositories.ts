import { AuthCode, type AuthCodePurpose } from '@/domain/auth/auth-code';
import type {
  AuthCodeRepository,
  PendingRegistrationRepository,
  SessionRepository,
  UserRepository,
} from '@/domain/auth/auth-repositories';
import { PendingRegistration } from '@/domain/auth/pending-registration';
import { Session } from '@/domain/auth/session';
import { User } from '@/domain/auth/user';
import type {
  AuthCodeDaoPort,
  AuthCodeRow,
  PendingRegistrationDaoPort,
  PendingRegistrationRow,
  SessionDaoPort,
  SessionRow,
  UserDaoPort,
  UserRow,
} from '../dao-ports/auth';
import type { StatementRunner } from '../statement-runner';

/** Filas ↔ entidades de autenticación */

function userToRow(user: User): UserRow {
  const s = user.toSnapshot();
  return {
    id: s.id,
    username: s.username,
    email: s.email,
    password_hash: s.passwordHash,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

function userFromRow(row: UserRow): User {
  return User.restore({
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function sessionToRow(session: Session): SessionRow {
  const s = session.toSnapshot();
  return { id: s.id, user_id: s.userId, token_hash: s.tokenHash, expires_at: s.expiresAt, created_at: s.createdAt };
}

function sessionFromRow(row: SessionRow): Session {
  return Session.restore({
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  });
}

function codeToRow(code: AuthCode): AuthCodeRow {
  const s = code.toSnapshot();
  return {
    id: s.id,
    email: s.email,
    purpose: s.purpose,
    code_hash: s.codeHash,
    attempts: s.attempts,
    expires_at: s.expiresAt,
    used_at: s.usedAt,
    created_at: s.createdAt,
  };
}

function codeFromRow(row: AuthCodeRow): AuthCode {
  return AuthCode.restore({
    id: row.id,
    email: row.email,
    // El CHECK de la tabla garantiza el valor
    purpose: row.purpose as AuthCodePurpose,
    codeHash: row.code_hash,
    attempts: row.attempts,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    createdAt: row.created_at,
  });
}

function pendingToRow(pending: PendingRegistration): PendingRegistrationRow {
  const s = pending.toSnapshot();
  return {
    id: s.id,
    username: s.username,
    email: s.email,
    password_hash: s.passwordHash,
    expires_at: s.expiresAt,
    created_at: s.createdAt,
  };
}

function pendingFromRow(row: PendingRegistrationRow): PendingRegistration {
  return PendingRegistration.restore({
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  });
}

export class DaoUserRepository implements UserRepository {
  constructor(
    private readonly dao: UserDaoPort,
    private readonly db: StatementRunner,
  ) {}

  save(user: User): Promise<void> {
    const row = userToRow(user);
    return this.db.run(async () => {
      if (await this.dao.exists(row.id)) await this.dao.update(row);
      else await this.dao.insert(row);
    });
  }

  findById(id: string): Promise<User | null> {
    return this.db.run(async () => {
      const row = await this.dao.findById(id);
      return row ? userFromRow(row) : null;
    });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.db.run(async () => {
      const row = await this.dao.findByEmail(email);
      return row ? userFromRow(row) : null;
    });
  }

  existsByUsername(username: string): Promise<boolean> {
    return this.db.run(() => this.dao.existsByUsername(username));
  }
}

export class DaoSessionRepository implements SessionRepository {
  constructor(
    private readonly dao: SessionDaoPort,
    private readonly db: StatementRunner,
  ) {}

  save(session: Session): Promise<void> {
    const row = sessionToRow(session);
    return this.db.run(() => this.dao.insert(row));
  }

  findByTokenHash(tokenHash: string): Promise<Session | null> {
    return this.db.run(async () => {
      const row = await this.dao.findByTokenHash(tokenHash);
      return row ? sessionFromRow(row) : null;
    });
  }

  deleteByTokenHash(tokenHash: string): Promise<void> {
    return this.db.run(async () => {
      await this.dao.deleteByTokenHash(tokenHash);
    });
  }

  deleteByUser(userId: string, exceptSessionId?: string): Promise<number> {
    return this.db.run(() => this.dao.deleteByUser(userId, exceptSessionId ?? null));
  }
}

export class DaoAuthCodeRepository implements AuthCodeRepository {
  constructor(
    private readonly dao: AuthCodeDaoPort,
    private readonly db: StatementRunner,
  ) {}

  save(code: AuthCode): Promise<void> {
    const row = codeToRow(code);
    return this.db.run(async () => {
      if (await this.dao.exists(row.id)) await this.dao.update(row);
      else await this.dao.insert(row);
    });
  }

  findLatestUnused(email: string, purpose: AuthCodePurpose): Promise<AuthCode | null> {
    return this.db.run(async () => {
      const row = await this.dao.findLatestUnused(email, purpose);
      return row ? codeFromRow(row) : null;
    });
  }

  revokeUnused(email: string, purpose: AuthCodePurpose, now: Date): Promise<void> {
    return this.db.run(() => this.dao.markUnusedAsUsed(email, purpose, now.toISOString()));
  }

  spend(code: AuthCode, now: Date): Promise<boolean> {
    return this.db.run(async () => (await this.dao.markUsed(code.id, now.toISOString())) > 0);
  }
}

export class DaoPendingRegistrationRepository implements PendingRegistrationRepository {
  constructor(
    private readonly dao: PendingRegistrationDaoPort,
    private readonly db: StatementRunner,
  ) {}

  save(pending: PendingRegistration): Promise<void> {
    const row = pendingToRow(pending);
    return this.db.run(() => this.dao.upsertByEmail(row));
  }

  findByEmail(email: string): Promise<PendingRegistration | null> {
    return this.db.run(async () => {
      const row = await this.dao.findByEmail(email);
      return row ? pendingFromRow(row) : null;
    });
  }

  deleteByEmail(email: string): Promise<void> {
    return this.db.run(async () => {
      await this.dao.deleteByEmail(email);
    });
  }
}
