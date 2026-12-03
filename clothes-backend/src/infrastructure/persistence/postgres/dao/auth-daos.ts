import {
  AUTH_CODE_COLUMNS,
  PENDING_REGISTRATION_COLUMNS,
  SESSION_COLUMNS,
  USER_COLUMNS,
  type AuthCodeDaoPort,
  type AuthCodeRow,
  type PendingRegistrationDaoPort,
  type PendingRegistrationRow,
  type SessionDaoPort,
  type SessionRow,
  type UserDaoPort,
  type UserRow,
} from '../../shared/dao-ports/auth';
import type { PostgresDatabase } from '../postgres-database';

/**
 * Mismo correo sin mayúsculas. El parámetro va en "C", como la columna: así
 * `lower` pliega solo ASCII en los dos lados (igual que NOCASE de SQLite) y la
 * consulta usa el índice sobre `lower(email)`.
 */
const SAME_EMAIL = `lower(email) = lower(CAST(:email AS text) COLLATE "C")`;

/** `:id, :username, …` de una lista de columnas */
const placeholders = (columns: readonly string[]) => columns.map((column) => `:${column}`).join(', ');

/** Acceso a `users`. Solo SQL. El correo compara sin mayúsculas (`lower`, índice único `users.email`). */
export class UserDao implements UserDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  async insert(row: UserRow): Promise<void> {
    await this.db.run(`INSERT INTO users (${USER_COLUMNS.join(', ')}) VALUES (${placeholders(USER_COLUMNS)})`, { ...row });
  }

  async update(row: UserRow): Promise<void> {
    await this.db.run(
      `UPDATE users
          SET username = :username, email = :email, password_hash = :password_hash, updated_at = :updated_at
        WHERE id = :id`,
      {
        id: row.id,
        username: row.username,
        email: row.email,
        password_hash: row.password_hash,
        updated_at: row.updated_at,
      },
    );
  }

  async exists(id: string): Promise<boolean> {
    return (await this.db.get('SELECT 1 AS found FROM users WHERE id = :id', { id })) !== null;
  }

  findById(id: string): Promise<UserRow | null> {
    return this.db.get<UserRow>(`SELECT ${USER_COLUMNS.join(', ')} FROM users WHERE id = :id`, { id });
  }

  findByEmail(email: string): Promise<UserRow | null> {
    return this.db.get<UserRow>(`SELECT ${USER_COLUMNS.join(', ')} FROM users WHERE ${SAME_EMAIL}`, {
      email,
    });
  }

  async existsByUsername(username: string): Promise<boolean> {
    return (await this.db.get('SELECT 1 AS found FROM users WHERE username = :username', { username })) !== null;
  }
}

/** Acceso a `sessions`. Solo SQL. */
export class SessionDao implements SessionDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  async insert(row: SessionRow): Promise<void> {
    await this.db.run(`INSERT INTO sessions (${SESSION_COLUMNS.join(', ')}) VALUES (${placeholders(SESSION_COLUMNS)})`, {
      ...row,
    });
  }

  findByTokenHash(tokenHash: string): Promise<SessionRow | null> {
    return this.db.get<SessionRow>(`SELECT ${SESSION_COLUMNS.join(', ')} FROM sessions WHERE token_hash = :token_hash`, {
      token_hash: tokenHash,
    });
  }

  deleteByTokenHash(tokenHash: string): Promise<number> {
    return this.db.run('DELETE FROM sessions WHERE token_hash = :token_hash', { token_hash: tokenHash });
  }

  deleteByUser(userId: string, exceptId: string | null): Promise<number> {
    // El CAST le da tipo al parámetro aunque llegue NULL
    return this.db.run(
      'DELETE FROM sessions WHERE user_id = :user_id AND (CAST(:except_id AS text) IS NULL OR id <> :except_id)',
      { user_id: userId, except_id: exceptId },
    );
  }
}

/** Acceso a `auth_codes`. Solo SQL. */
export class AuthCodeDao implements AuthCodeDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  async insert(row: AuthCodeRow): Promise<void> {
    await this.db.run(
      `INSERT INTO auth_codes (${AUTH_CODE_COLUMNS.join(', ')}) VALUES (${placeholders(AUTH_CODE_COLUMNS)})`,
      { ...row },
    );
  }

  async update(row: AuthCodeRow): Promise<void> {
    await this.db.run('UPDATE auth_codes SET attempts = :attempts, used_at = :used_at WHERE id = :id', {
      id: row.id,
      attempts: row.attempts,
      used_at: row.used_at,
    });
  }

  async exists(id: string): Promise<boolean> {
    return (await this.db.get('SELECT 1 AS found FROM auth_codes WHERE id = :id', { id })) !== null;
  }

  findLatestUnused(email: string, purpose: string): Promise<AuthCodeRow | null> {
    return this.db.get<AuthCodeRow>(
      `SELECT ${AUTH_CODE_COLUMNS.join(', ')} FROM auth_codes
        WHERE ${SAME_EMAIL} AND purpose = :purpose AND used_at IS NULL
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
      { email, purpose },
    );
  }

  async markUnusedAsUsed(email: string, purpose: string, usedAt: string): Promise<void> {
    await this.db.run(
      `UPDATE auth_codes SET used_at = :used_at
        WHERE ${SAME_EMAIL} AND purpose = :purpose AND used_at IS NULL`,
      { email, purpose, used_at: usedAt },
    );
  }

  /** Con READ COMMITTED, el segundo UPDATE espera al primero y ya no encuentra la fila sin usar */
  markUsed(id: string, usedAt: string): Promise<number> {
    return this.db.run('UPDATE auth_codes SET used_at = :used_at WHERE id = :id AND used_at IS NULL', {
      id,
      used_at: usedAt,
    });
  }
}

/** Acceso a `pending_registrations`. Solo SQL. Una fila por correo (sin mayúsculas). */
export class PendingRegistrationDao implements PendingRegistrationDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  async upsertByEmail(row: PendingRegistrationRow): Promise<void> {
    await this.db.run(
      `INSERT INTO pending_registrations (${PENDING_REGISTRATION_COLUMNS.join(', ')})
       VALUES (${placeholders(PENDING_REGISTRATION_COLUMNS)})
       ON CONFLICT (lower(email)) DO UPDATE SET
         id = EXCLUDED.id,
         username = EXCLUDED.username,
         password_hash = EXCLUDED.password_hash,
         expires_at = EXCLUDED.expires_at,
         created_at = EXCLUDED.created_at`,
      { ...row },
    );
  }

  findByEmail(email: string): Promise<PendingRegistrationRow | null> {
    return this.db.get<PendingRegistrationRow>(
      `SELECT ${PENDING_REGISTRATION_COLUMNS.join(', ')} FROM pending_registrations WHERE ${SAME_EMAIL}`,
      { email },
    );
  }

  deleteByEmail(email: string): Promise<number> {
    return this.db.run(`DELETE FROM pending_registrations WHERE ${SAME_EMAIL}`, { email });
  }
}
