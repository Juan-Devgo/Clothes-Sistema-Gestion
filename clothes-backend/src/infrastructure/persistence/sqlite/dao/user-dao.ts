import type { Database } from 'bun:sqlite';

export interface UserRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

const COLUMNS = 'id, username, email, password_hash, created_at, updated_at';

/** Acceso a `users`. Solo SQL. El correo compara sin mayúsculas (`COLLATE NOCASE`). */
export class UserDao {
  constructor(private readonly db: Database) {}

  insert(row: UserRow): void {
    this.db
      .query(
        `INSERT INTO users (${COLUMNS})
         VALUES ($id, $username, $email, $password_hash, $created_at, $updated_at)`,
      )
      .run({ ...row });
  }

  update(row: UserRow): void {
    this.db
      .query(
        `UPDATE users
            SET username = $username, email = $email, password_hash = $password_hash, updated_at = $updated_at
          WHERE id = $id`,
      )
      .run({
        id: row.id,
        username: row.username,
        email: row.email,
        password_hash: row.password_hash,
        updated_at: row.updated_at,
      });
  }

  exists(id: string): boolean {
    return this.db.query('SELECT 1 FROM users WHERE id = $id').get({ id }) !== null;
  }

  findById(id: string): UserRow | null {
    return this.db.query<UserRow, { id: string }>(`SELECT ${COLUMNS} FROM users WHERE id = $id`).get({ id });
  }

  findByEmail(email: string): UserRow | null {
    return this.db
      .query<UserRow, { email: string }>(`SELECT ${COLUMNS} FROM users WHERE email = $email`)
      .get({ email });
  }

  existsByUsername(username: string): boolean {
    return this.db.query('SELECT 1 FROM users WHERE username = $username').get({ username }) !== null;
  }
}
