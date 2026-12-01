import type { SessionRepository } from '@/domain/auth/auth-repositories';
import { Session } from '@/domain/auth/session';
import type { SessionDao, SessionRow } from '../dao/session-dao';

function toRow(session: Session): SessionRow {
  const s = session.toSnapshot();
  return { id: s.id, user_id: s.userId, token_hash: s.tokenHash, expires_at: s.expiresAt, created_at: s.createdAt };
}

function toEntity(row: SessionRow): Session {
  return Session.restore({
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  });
}

export class SqliteSessionRepository implements SessionRepository {
  constructor(private readonly dao: SessionDao) {}

  save(session: Session): void {
    this.dao.insert(toRow(session));
  }

  findByTokenHash(tokenHash: string): Session | null {
    const row = this.dao.findByTokenHash(tokenHash);
    return row ? toEntity(row) : null;
  }

  deleteByTokenHash(tokenHash: string): void {
    this.dao.deleteByTokenHash(tokenHash);
  }

  deleteByUser(userId: string, exceptSessionId?: string): number {
    return this.dao.deleteByUser(userId, exceptSessionId ?? null);
  }
}
