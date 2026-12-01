import { AuthCode, type AuthCodePurpose } from '@/domain/auth/auth-code';
import type { AuthCodeRepository } from '@/domain/auth/auth-repositories';
import type { AuthCodeDao, AuthCodeRow } from '../dao/auth-code-dao';

function toRow(code: AuthCode): AuthCodeRow {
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

function toEntity(row: AuthCodeRow): AuthCode {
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

export class SqliteAuthCodeRepository implements AuthCodeRepository {
  constructor(private readonly dao: AuthCodeDao) {}

  save(code: AuthCode): void {
    const row = toRow(code);
    if (this.dao.exists(row.id)) this.dao.update(row);
    else this.dao.insert(row);
  }

  findLatestUnused(email: string, purpose: AuthCodePurpose): AuthCode | null {
    const row = this.dao.findLatestUnused(email, purpose);
    return row ? toEntity(row) : null;
  }

  revokeUnused(email: string, purpose: AuthCodePurpose, now: Date): void {
    this.dao.markUnusedAsUsed(email, purpose, now.toISOString());
  }
}
