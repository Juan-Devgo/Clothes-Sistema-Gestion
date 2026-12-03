import type { Database } from 'bun:sqlite';
import type { AccountDaoPort, NewAccountRow } from '../../shared/dao-ports/customer';

/** Acceso a `accounts`. Solo SQL. */
export class AccountDao implements AccountDaoPort {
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
