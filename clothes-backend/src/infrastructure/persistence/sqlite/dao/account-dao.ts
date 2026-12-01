import type { Database } from 'bun:sqlite';

export interface NewAccountRow {
  id: string;
  customer_id: string;
  created_at: string;
}

/** Acceso a `accounts`. Solo SQL. */
export class AccountDao {
  constructor(private readonly db: Database) {}

  /** Estado `FREE` y moneda `COP` salen de los valores por defecto de la tabla */
  insert(row: NewAccountRow): void {
    this.db
      .query(
        `INSERT INTO accounts (id, customer_id, created_at, updated_at)
         VALUES ($id, $customer_id, $created_at, $created_at)`,
      )
      .run({ ...row });
  }
}
