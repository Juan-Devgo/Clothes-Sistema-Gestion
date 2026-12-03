import type { Database } from 'bun:sqlite';
import type { Clock } from '@/domain/shared/ports';
import { createRepositories, type DaoSet, type Persistence } from '../shared/persistence';
import { AccountDao } from './dao/account-dao';
import { AuthCodeDao } from './dao/auth-code-dao';
import { CatalogDao } from './dao/catalog-dao';
import { CustomerDao } from './dao/customer-dao';
import { DashboardDao } from './dao/dashboard-dao';
import { EventDao } from './dao/event-dao';
import { LedgerDao } from './dao/ledger-dao';
import { LocationDao } from './dao/location-dao';
import { OrderDao } from './dao/order-dao';
import { PendingRegistrationDao } from './dao/pending-registration-dao';
import { ProductDao } from './dao/product-dao';
import { PromoDao } from './dao/promo-dao';
import { SaleDao } from './dao/sale-dao';
import { SessionDao } from './dao/session-dao';
import { SupplierDao } from './dao/supplier-dao';
import { SupplyDao } from './dao/supply-dao';
import { UserDao } from './dao/user-dao';
import { migrate } from './migrator';
import { SqliteGate } from './sqlite-gate';
import { SqliteStatementRunner } from './sqlite-statement-runner';
import { SqliteTransactionRunner } from './sqlite-transaction-runner';

export interface SqlitePersistenceOptions {
  /** Conexión abierta con `openDatabase` */
  db: Database;
  /** El mismo reloj del contenedor */
  clock: Clock;
}

/** Los DAO de SQLite sobre una conexión */
export function createSqliteDaos(db: Database): DaoSet {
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
 * Persistencia sobre SQLite: una sola puerta para la conexión, compartida por
 * todos los repositorios y por el ejecutor de transacciones.
 */
export function createSqlitePersistence({ db, clock }: SqlitePersistenceOptions): Persistence {
  const gate = new SqliteGate(db);
  return {
    ...createRepositories(createSqliteDaos(db), new SqliteStatementRunner(gate), clock),
    tx: new SqliteTransactionRunner(gate),
    migrate: async () => migrate(db),
  };
}
