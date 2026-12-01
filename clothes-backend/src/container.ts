import type { Database } from 'bun:sqlite';
import type { AuthConfig, AuthDeps } from '@/application/auth/auth-deps';
import { buildAuthUseCases } from '@/application/auth/auth-use-cases';
import { CreateLocation } from '@/application/location/create-location';
import { DeleteLocation } from '@/application/location/delete-location';
import { GetLocation } from '@/application/location/get-location';
import { ListLocations } from '@/application/location/list-locations';
import { UpdateLocation } from '@/application/location/update-location';
import { GetDashboard } from '@/application/dashboard/get-dashboard';
import { buildCustomerUseCases } from '@/application/customer/customer-use-cases';
import { buildAccountUseCases } from '@/application/account/account-use-cases';
import { buildEventUseCases } from '@/application/event/event-use-cases';
import { LedgerSync } from '@/application/ledger/ledger-sync';
import { buildProductUseCases } from '@/application/product/product-use-cases';
import { buildPromoUseCases } from '@/application/promo/promo-use-cases';
import { buildPaymentUseCases } from '@/application/payment/payment-use-cases';
import { buildDetailUseCases } from '@/application/sale/detail-use-cases';
import { buildSaleUseCases } from '@/application/sale/sale-use-cases';
import { buildSupplierUseCases } from '@/application/supplier/supplier-use-cases';
import { buildSupplyUseCases } from '@/application/supply/supply-use-cases';
import type { PhotoStorage } from '@/domain/product/photo';
import type { Clock, IdGenerator } from '@/domain/shared/ports';
import { ConsoleMailer } from '@/infrastructure/mail/console-mailer';
import { AccountDao } from '@/infrastructure/persistence/sqlite/dao/account-dao';
import { AuthCodeDao } from '@/infrastructure/persistence/sqlite/dao/auth-code-dao';
import { CatalogDao } from '@/infrastructure/persistence/sqlite/dao/catalog-dao';
import { DashboardDao } from '@/infrastructure/persistence/sqlite/dao/dashboard-dao';
import { CustomerDao } from '@/infrastructure/persistence/sqlite/dao/customer-dao';
import { EventDao } from '@/infrastructure/persistence/sqlite/dao/event-dao';
import { LedgerDao } from '@/infrastructure/persistence/sqlite/dao/ledger-dao';
import { OrderDao } from '@/infrastructure/persistence/sqlite/dao/order-dao';
import { ProductDao } from '@/infrastructure/persistence/sqlite/dao/product-dao';
import { PromoDao } from '@/infrastructure/persistence/sqlite/dao/promo-dao';
import { SaleDao } from '@/infrastructure/persistence/sqlite/dao/sale-dao';
import { SupplierDao } from '@/infrastructure/persistence/sqlite/dao/supplier-dao';
import { SupplyDao } from '@/infrastructure/persistence/sqlite/dao/supply-dao';
import { LocationDao } from '@/infrastructure/persistence/sqlite/dao/location-dao';
import { PendingRegistrationDao } from '@/infrastructure/persistence/sqlite/dao/pending-registration-dao';
import { SessionDao } from '@/infrastructure/persistence/sqlite/dao/session-dao';
import { UserDao } from '@/infrastructure/persistence/sqlite/dao/user-dao';
import { SqliteAccountRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-account-repository';
import { SqliteAuthCodeRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-auth-code-repository';
import { SqliteCatalogRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-catalog-repository';
import { SqliteCustomerRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-customer-repository';
import { SqliteDashboardRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-dashboard-repository';
import { SqliteEventRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-event-repository';
import { SqliteOrderRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-order-repository';
import { SqliteLedgerRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-ledger-repository';
import { SqliteProductRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-product-repository';
import { SqlitePromoRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-promo-repository';
import { SqliteSaleRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-sale-repository';
import { SqliteSupplierRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-supplier-repository';
import { SqliteSupplyRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-supply-repository';
import { SqliteLocationRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-location-repository';
import { SqlitePendingRegistrationRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-pending-registration-repository';
import { SqliteSessionRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-session-repository';
import { SqliteUserRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-user-repository';
import { SqliteTransactionRunner } from '@/infrastructure/persistence/sqlite/sqlite-transaction-runner';
import { BunPasswordHasher } from '@/infrastructure/security/bun-password-hasher';
import { CryptoSecrets } from '@/infrastructure/security/crypto-secrets';
import { InMemoryRateLimiter } from '@/infrastructure/security/in-memory-rate-limiter';
import { SystemClock } from '@/infrastructure/system/system-clock';
import { UuidV7Generator } from '@/infrastructure/system/uuid-v7-generator';
import { FilesystemPhotoStorage } from '@/infrastructure/storage/filesystem-photo-storage';

const HOUR = 60 * 60_000;

/** Intentos por clave (login, registro, recuperación) cada 15 minutos */
const ATTEMPTS = { limit: 5, windowMs: 15 * 60_000 };

const DEFAULT_AUTH_CONFIG: AuthConfig = {
  adminEmail: 'admin@localhost',
  sessionTtlMs: 7 * 24 * HOUR,
};

/** Adaptadores de auth que se pueden cambiar (tests, otro proveedor de correo) */
export type AuthAdapters = Partial<Pick<AuthDeps, 'hasher' | 'mailer' | 'limiter' | 'secrets' | 'digest'>>;

export interface ContainerOptions {
  db: Database;
  clock?: Clock;
  ids?: IdGenerator;
  /** Fotos de productos; por defecto, `data/photos` */
  photos?: PhotoStorage;
  auth?: AuthAdapters;
  config?: Partial<AuthConfig>;
}

/**
 * Raíz de composición: el único lugar que conoce las implementaciones
 * concretas. DAO → repositorio → caso de uso; la API solo recibe los casos de uso.
 */
export function buildContainer({
  db,
  clock = new SystemClock(),
  ids = new UuidV7Generator(),
  photos = new FilesystemPhotoStorage('data/photos'),
  auth = {},
  config = {},
}: ContainerOptions) {
  const locations = new SqliteLocationRepository(new LocationDao(db));
  const customers = new SqliteCustomerRepository(new CustomerDao(db), clock);
  const events = new SqliteEventRepository(new EventDao(db));
  const tx = new SqliteTransactionRunner(db);
  const deps = { ids, clock, tx };
  const secrets = new CryptoSecrets();

  const supplyUseCases = buildSupplyUseCases(
    new SqliteSupplyRepository(new SupplyDao(db)),
    new SqliteOrderRepository(new OrderDao(db)),
    deps,
  );
  const eventUseCases = buildEventUseCases(events, customers, deps);
  const promos = new SqlitePromoRepository(new PromoDao(db));
  const productRepository = new SqliteProductRepository(new ProductDao(db));
  const products = buildProductUseCases({
    ...deps,
    products: productRepository,
    promos,
    catalog: new SqliteCatalogRepository(new CatalogDao(db)),
    photos,
  });
  const ledgers = new SqliteLedgerRepository(new LedgerDao(db));
  const ledger = new LedgerSync(ledgers);
  const movementDeps = {
    ...deps,
    sales: new SqliteSaleRepository(new SaleDao(db)),
    products: productRepository,
    promos,
    ledgers,
    ledger,
  };

  const authDeps: AuthDeps = {
    users: new SqliteUserRepository(new UserDao(db)),
    sessions: new SqliteSessionRepository(new SessionDao(db)),
    codes: new SqliteAuthCodeRepository(new AuthCodeDao(db)),
    pending: new SqlitePendingRegistrationRepository(new PendingRegistrationDao(db)),
    hasher: auth.hasher ?? new BunPasswordHasher(),
    secrets: auth.secrets ?? secrets,
    digest: auth.digest ?? secrets,
    mailer: auth.mailer ?? new ConsoleMailer(),
    limiter: auth.limiter ?? new InMemoryRateLimiter({ ...ATTEMPTS, clock }),
    tx,
    ids,
    clock,
    config: { ...DEFAULT_AUTH_CONFIG, ...config },
  };

  return {
    config: authDeps.config,
    auth: buildAuthUseCases(authDeps),
    locations: {
      create: new CreateLocation(locations, ids, clock),
      update: new UpdateLocation(locations, clock),
      delete: new DeleteLocation(locations),
      get: new GetLocation(locations),
      list: new ListLocations(locations),
    },
    suppliers: buildSupplierUseCases(new SqliteSupplierRepository(new SupplierDao(db)), deps),
    supplies: supplyUseCases.supplies,
    orders: supplyUseCases.orders,
    customers: buildCustomerUseCases(customers, new SqliteAccountRepository(new AccountDao(db)), deps),
    events: eventUseCases.events,
    customerEvents: eventUseCases.customerEvents,
    products,
    promos: buildPromoUseCases(promos, deps),
    sales: buildSaleUseCases(movementDeps),
    payments: buildPaymentUseCases(movementDeps),
    details: buildDetailUseCases(movementDeps),
    accounts: buildAccountUseCases(ledgers, ledger, { customers, sales: movementDeps.sales }),
    dashboard: new GetDashboard({ dashboard: new SqliteDashboardRepository(new DashboardDao(db)), ledger, clock, tx }),
  };
}

export type Container = ReturnType<typeof buildContainer>;
