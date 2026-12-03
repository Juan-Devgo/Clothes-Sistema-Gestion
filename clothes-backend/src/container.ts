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
import type { Persistence } from '@/infrastructure/persistence/shared/persistence';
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
  /**
   * Repositorios y transacciones de un motor (`createSqlitePersistence`,
   * `createPostgresPersistence`), armados con el mismo `clock`.
   */
  persistence: Persistence;
  clock?: Clock;
  ids?: IdGenerator;
  /** Fotos de productos; por defecto, `data/photos` */
  photos?: PhotoStorage;
  auth?: AuthAdapters;
  config?: Partial<AuthConfig>;
}

/**
 * Raíz de composición: el único lugar que conoce las implementaciones
 * concretas. Persistencia (DAO → repositorio) → caso de uso; la API solo recibe
 * los casos de uso.
 */
export function buildContainer({
  persistence,
  clock = new SystemClock(),
  ids = new UuidV7Generator(),
  photos = new FilesystemPhotoStorage('data/photos'),
  auth = {},
  config = {},
}: ContainerOptions) {
  const { locations, customers, events, promos, ledgers, sales, tx } = persistence;
  const deps = { ids, clock, tx };
  const secrets = new CryptoSecrets();

  const supplyUseCases = buildSupplyUseCases(persistence.supplies, persistence.orders, deps);
  const eventUseCases = buildEventUseCases(events, customers, deps);
  const products = buildProductUseCases({
    ...deps,
    products: persistence.products,
    promos,
    catalog: persistence.catalog,
    photos,
  });
  const ledger = new LedgerSync(ledgers);
  const movementDeps = { ...deps, sales, products: persistence.products, promos, ledgers, ledger };

  const authDeps: AuthDeps = {
    users: persistence.users,
    sessions: persistence.sessions,
    codes: persistence.codes,
    pending: persistence.pending,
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
    suppliers: buildSupplierUseCases(persistence.suppliers, deps),
    supplies: supplyUseCases.supplies,
    orders: supplyUseCases.orders,
    customers: buildCustomerUseCases(customers, persistence.accounts, deps),
    events: eventUseCases.events,
    customerEvents: eventUseCases.customerEvents,
    products,
    promos: buildPromoUseCases(promos, deps),
    sales: buildSaleUseCases(movementDeps),
    payments: buildPaymentUseCases(movementDeps),
    details: buildDetailUseCases(movementDeps),
    accounts: buildAccountUseCases(ledgers, ledger, { customers, sales }),
    dashboard: new GetDashboard({ dashboard: persistence.dashboard, ledger, clock, tx }),
  };
}

export type Container = ReturnType<typeof buildContainer>;
