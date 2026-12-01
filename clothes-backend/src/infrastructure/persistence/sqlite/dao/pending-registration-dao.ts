import type { Database } from 'bun:sqlite';

export interface PendingRegistrationRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  expires_at: string;
  created_at: string;
}

const COLUMNS = 'id, username, email, password_hash, expires_at, created_at';

/** Acceso a `pending_registrations`. Solo SQL. */
export class PendingRegistrationDao {
  constructor(private readonly db: Database) {}

  /** Una fila por correo: si ya había una, la reemplaza */
  upsertByEmail(row: PendingRegistrationRow): void {
    this.db
      .query(
        `INSERT INTO pending_registrations (${COLUMNS})
         VALUES ($id, $username, $email, $password_hash, $expires_at, $created_at)
         ON CONFLICT (email) DO UPDATE SET
           id = excluded.id,
           username = excluded.username,
           password_hash = excluded.password_hash,
           expires_at = excluded.expires_at,
           created_at = excluded.created_at`,
      )
      .run({ ...row });
  }

  findByEmail(email: string): PendingRegistrationRow | null {
    return this.db
      .query<PendingRegistrationRow, { email: string }>(
        `SELECT ${COLUMNS} FROM pending_registrations WHERE email = $email`,
      )
      .get({ email });
  }

  deleteByEmail(email: string): number {
    return this.db.query('DELETE FROM pending_registrations WHERE email = $email').run({ email }).changes;
  }
}
