import type { Database } from 'bun:sqlite';
import { SESSION_COLUMNS, type SessionDaoPort, type SessionRow } from '../../shared/dao-ports/auth';

const COLUMNS = SESSION_COLUMNS.join(', ');

/** Acceso a `sessions`. Solo SQL. */
export class SessionDao implements SessionDaoPort {
  constructor(private readonly db: Database) {}

  /** Las sesiones no cambian: se crean y se borran */
  insert(row: SessionRow): void {
    this.db
      .query(
        `INSERT INTO sessions (${COLUMNS})
         VALUES ($id, $user_id, $token_hash, $expires_at, $created_at)`,
      )
      .run({ ...row });
  }

  findByTokenHash(tokenHash: string): SessionRow | null {
    return this.db
      .query<SessionRow, { token_hash: string }>(`SELECT ${COLUMNS} FROM sessions WHERE token_hash = $token_hash`)
      .get({ token_hash: tokenHash });
  }

  deleteByTokenHash(tokenHash: string): number {
    return this.db.query('DELETE FROM sessions WHERE token_hash = $token_hash').run({ token_hash: tokenHash }).changes;
  }

  deleteByUser(userId: string, exceptId: string | null): number {
    return this.db
      .query('DELETE FROM sessions WHERE user_id = $user_id AND ($except_id IS NULL OR id <> $except_id)')
      .run({ user_id: userId, except_id: exceptId }).changes;
  }
}
