import type { PendingRegistrationRepository } from '@/domain/auth/auth-repositories';
import { PendingRegistration } from '@/domain/auth/pending-registration';
import type { PendingRegistrationDao, PendingRegistrationRow } from '../dao/pending-registration-dao';

function toRow(pending: PendingRegistration): PendingRegistrationRow {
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

function toEntity(row: PendingRegistrationRow): PendingRegistration {
  return PendingRegistration.restore({
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  });
}

export class SqlitePendingRegistrationRepository implements PendingRegistrationRepository {
  constructor(private readonly dao: PendingRegistrationDao) {}

  save(pending: PendingRegistration): void {
    this.dao.upsertByEmail(toRow(pending));
  }

  findByEmail(email: string): PendingRegistration | null {
    const row = this.dao.findByEmail(email);
    return row ? toEntity(row) : null;
  }

  deleteByEmail(email: string): void {
    this.dao.deleteByEmail(email);
  }
}
