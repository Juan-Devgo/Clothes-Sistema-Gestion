import type { Database } from 'bun:sqlite';
import {
  PENDING_REGISTRATION_COLUMNS,
  type PendingRegistrationDaoPort,
  type PendingRegistrationRow,
} from '../../shared/dao-ports/auth';

const COLUMNS = PENDING_REGISTRATION_COLUMNS.join(', ');

/** Acceso a `pending_registrations`. Solo SQL. */
export class PendingRegistrationDao implements PendingRegistrationDaoPort {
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
