import type { UserRepository } from '@/domain/auth/auth-repositories';
import { User } from '@/domain/auth/user';
import type { UserDao, UserRow } from '../dao/user-dao';
import { translateConstraintViolation } from '../sqlite-errors';

function toRow(user: User): UserRow {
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

function toEntity(row: UserRow): User {
  return User.restore({
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export class SqliteUserRepository implements UserRepository {
  constructor(private readonly dao: UserDao) {}

  save(user: User): void {
    const row = toRow(user);
    translateConstraintViolation(() => {
      if (this.dao.exists(row.id)) this.dao.update(row);
      else this.dao.insert(row);
    });
  }

  findById(id: string): User | null {
    const row = this.dao.findById(id);
    return row ? toEntity(row) : null;
  }

  findByEmail(email: string): User | null {
    const row = this.dao.findByEmail(email);
    return row ? toEntity(row) : null;
  }

  existsByUsername(username: string): boolean {
    return this.dao.existsByUsername(username);
  }
}
