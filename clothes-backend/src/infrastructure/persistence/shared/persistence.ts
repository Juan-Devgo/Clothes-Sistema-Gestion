import type { AccountRepository } from '@/domain/account/account-repository';
import type {
  AuthCodeRepository,
  PendingRegistrationRepository,
  SessionRepository,
  UserRepository,
} from '@/domain/auth/auth-repositories';
import type { CustomerRepository } from '@/domain/customer/customer-repository';
import type { DashboardRepository } from '@/domain/dashboard/dashboard-repository';
import type { EventRepository } from '@/domain/event/event-repository';
import type { LedgerRepository } from '@/domain/ledger/ledger-repository';
import type { LocationRepository } from '@/domain/location/location-repository';
import type { CatalogRepository } from '@/domain/product/catalog';
import type { ProductRepository } from '@/domain/product/product-repository';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import type { SaleRepository } from '@/domain/sale/sale-repository';
import type { Clock, TransactionRunner } from '@/domain/shared/ports';
import type { SupplierRepository } from '@/domain/supplier/supplier-repository';
import type { OrderRepository, SupplyRepository } from '@/domain/supply/supply-repository';
import type { AuthCodeDaoPort, PendingRegistrationDaoPort, SessionDaoPort, UserDaoPort } from './dao-ports/auth';
import type { AccountDaoPort, CustomerDaoPort, EventDaoPort } from './dao-ports/customer';
import type { DashboardDaoPort } from './dao-ports/dashboard';
import type { LocationDaoPort } from './dao-ports/location';
import type { CatalogDaoPort, ProductDaoPort, PromoDaoPort } from './dao-ports/product';
import type { LedgerDaoPort, SaleDaoPort } from './dao-ports/sale';
import type { OrderDaoPort, SupplierDaoPort, SupplyDaoPort } from './dao-ports/supplier';
import {
  DaoAuthCodeRepository,
  DaoPendingRegistrationRepository,
  DaoSessionRepository,
  DaoUserRepository,
} from './repositories/auth-repositories';
import { DaoAccountRepository, DaoCustomerRepository, DaoEventRepository } from './repositories/customer-repositories';
import { DaoDashboardRepository } from './repositories/dashboard-repository';
import { DaoLocationRepository } from './repositories/location-repository';
import { DaoCatalogRepository, DaoProductRepository, DaoPromoRepository } from './repositories/product-repositories';
import { DaoLedgerRepository, DaoSaleRepository } from './repositories/sale-repositories';
import { DaoOrderRepository, DaoSupplierRepository, DaoSupplyRepository } from './repositories/supplier-repositories';
import type { StatementRunner } from './statement-runner';

/** Los repositorios de todos los módulos, sobre un mismo motor */
export interface Repositories {
  users: UserRepository;
  sessions: SessionRepository;
  codes: AuthCodeRepository;
  pending: PendingRegistrationRepository;
  locations: LocationRepository;
  suppliers: SupplierRepository;
  supplies: SupplyRepository;
  orders: OrderRepository;
  customers: CustomerRepository;
  accounts: AccountRepository;
  events: EventRepository;
  catalog: CatalogRepository;
  products: ProductRepository;
  promos: PromoRepository;
  sales: SaleRepository;
  ledgers: LedgerRepository;
  dashboard: DashboardRepository;
}

/**
 * Lo que el contenedor necesita de la persistencia, igual para SQLite y
 * Postgres: los repositorios, las transacciones y las migraciones.
 */
export interface Persistence extends Repositories {
  tx: TransactionRunner;
  /** Aplica las migraciones pendientes; devuelve los nombres aplicados */
  migrate(): Promise<string[]>;
}

/** Los DAO de un motor: solo SQL, uno por tabla o vista */
export interface DaoSet {
  users: UserDaoPort;
  sessions: SessionDaoPort;
  codes: AuthCodeDaoPort;
  pending: PendingRegistrationDaoPort;
  locations: LocationDaoPort;
  suppliers: SupplierDaoPort;
  supplies: SupplyDaoPort;
  orders: OrderDaoPort;
  customers: CustomerDaoPort;
  accounts: AccountDaoPort;
  events: EventDaoPort;
  catalog: CatalogDaoPort;
  products: ProductDaoPort;
  promos: PromoDaoPort;
  sales: SaleDaoPort;
  ledgers: LedgerDaoPort;
  dashboard: DashboardDaoPort;
}

/**
 * Arma los repositorios (comunes a los motores) sobre los DAO de un motor y su
 * forma de ejecutar y traducir errores. `clock` da el día de hoy al ordenar
 * clientes por cumpleaños: debe ser el mismo reloj del contenedor.
 */
export function createRepositories(daos: DaoSet, db: StatementRunner, clock: Clock): Repositories {
  return {
    users: new DaoUserRepository(daos.users, db),
    sessions: new DaoSessionRepository(daos.sessions, db),
    codes: new DaoAuthCodeRepository(daos.codes, db),
    pending: new DaoPendingRegistrationRepository(daos.pending, db),
    locations: new DaoLocationRepository(daos.locations, db),
    suppliers: new DaoSupplierRepository(daos.suppliers, db),
    supplies: new DaoSupplyRepository(daos.supplies, db),
    orders: new DaoOrderRepository(daos.orders, db),
    customers: new DaoCustomerRepository(daos.customers, clock, db),
    accounts: new DaoAccountRepository(daos.accounts, db),
    events: new DaoEventRepository(daos.events, db),
    catalog: new DaoCatalogRepository(daos.catalog, db),
    products: new DaoProductRepository(daos.products, db),
    promos: new DaoPromoRepository(daos.promos, db),
    sales: new DaoSaleRepository(daos.sales, db),
    ledgers: new DaoLedgerRepository(daos.ledgers, db),
    dashboard: new DaoDashboardRepository(daos.dashboard, db),
  };
}
