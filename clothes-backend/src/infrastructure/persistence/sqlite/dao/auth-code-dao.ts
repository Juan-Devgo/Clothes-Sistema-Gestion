import type { Database } from 'bun:sqlite';

export interface AuthCodeRow {
  id: string;
  email: string;
  purpose: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

const COLUMNS = 'id, email, purpose, code_hash, attempts, expires_at, used_at, created_at';

/** Acceso a `auth_codes`. Solo SQL. */
export class AuthCodeDao {
  constructor(private readonly db: Database) {}

  insert(row: AuthCodeRow): void {
    this.db
      .query(
        `INSERT INTO auth_codes (${COLUMNS})
         VALUES ($id, $email, $purpose, $code_hash, $attempts, $expires_at, $used_at, $created_at)`,
      )
      .run({ ...row });
  }

  /** Lo único que cambia de un código: intentos y uso */
  update(row: AuthCodeRow): void {
    this.db
      .query('UPDATE auth_codes SET attempts = $attempts, used_at = $used_at WHERE id = $id')
      .run({ id: row.id, attempts: row.attempts, used_at: row.used_at });
  }

  exists(id: string): boolean {
    return this.db.query('SELECT 1 FROM auth_codes WHERE id = $id').get({ id }) !== null;
  }

  findLatestUnused(email: string, purpose: string): AuthCodeRow | null {
    return this.db
      .query<AuthCodeRow, { email: string; purpose: string }>(
        `SELECT ${COLUMNS} FROM auth_codes
          WHERE email = $email AND purpose = $purpose AND used_at IS NULL
          ORDER BY created_at DESC, id DESC
          LIMIT 1`,
      )
      .get({ email, purpose });
  }

  markUnusedAsUsed(email: string, purpose: string, usedAt: string): void {
    this.db
      .query(
        `UPDATE auth_codes SET used_at = $used_at
          WHERE email = $email AND purpose = $purpose AND used_at IS NULL`,
      )
      .run({ email, purpose, used_at: usedAt });
  }
}
