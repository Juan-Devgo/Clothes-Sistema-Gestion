import type { Clock } from '@/domain/shared/ports';
import { createRepositories, type DaoSet, type Persistence } from '../shared/persistence';
import type { SqlClient } from './client/sql-client';
import { AuthCodeDao, PendingRegistrationDao, SessionDao, UserDao } from './dao/auth-daos';
import { AccountDao, CustomerDao, EventDao } from './dao/customer-daos';
import { DashboardDao } from './dao/dashboard-dao';
import { LocationDao } from './dao/location-dao';
import { CatalogDao, ProductDao, PromoDao } from './dao/product-daos';
import { LedgerDao, SaleDao } from './dao/sale-daos';
import { OrderDao, SupplierDao, SupplyDao } from './dao/supplier-daos';
import { migratePostgres, type Migration } from './migrator';
import { PostgresDatabase, PostgresStatementRunner, PostgresTransactionRunner } from './postgres-database';

export interface PostgresPersistenceOptions {
  /** `DataApiClient` (Aurora, Lambda) o `BunSqlClient` (URL: tests y local) */
  client: SqlClient;
  /** El mismo reloj del contenedor */
  clock: Clock;
  /** Migraciones a aplicar; por defecto, las de `postgres/migrations/` (incrustadas) */
  migrations?: readonly Migration[];
}

export interface PostgresPersistence extends Persistence {
  /** Cierra el cliente (conexiones del pool o cliente del SDK) */
  close(): Promise<void>;
}

/** Los DAO de Postgres sobre una conexión lógica */
export function createPostgresDaos(db: PostgresDatabase): DaoSet {
  return {
    users: new UserDao(db),
    sessions: new SessionDao(db),
    codes: new AuthCodeDao(db),
    pending: new PendingRegistrationDao(db),
    locations: new LocationDao(db),
    suppliers: new SupplierDao(db),
    supplies: new SupplyDao(db),
    orders: new OrderDao(db),
    customers: new CustomerDao(db),
    accounts: new AccountDao(db),
    events: new EventDao(db),
    catalog: new CatalogDao(db),
    products: new ProductDao(db),
    promos: new PromoDao(db),
    sales: new SaleDao(db),
    ledgers: new LedgerDao(db),
    dashboard: new DashboardDao(db),
  };
}

/**
 * Persistencia sobre Postgres: los mismos repositorios que SQLite sobre los DAO
 * de Postgres. Cada transacción tiene su propia sesión en el motor (un
 * `transactionId` de la Data API o una conexión reservada de `Bun.sql`), así
 * que corren en paralelo.
 */
export function createPostgresPersistence({ client, clock, migrations }: PostgresPersistenceOptions): PostgresPersistence {
  const db = new PostgresDatabase(client);
  return {
    ...createRepositories(createPostgresDaos(db), new PostgresStatementRunner(), clock),
    tx: new PostgresTransactionRunner(db),
    migrate: () => migratePostgres(db, migrations),
    close: () => client.close(),
  };
}
