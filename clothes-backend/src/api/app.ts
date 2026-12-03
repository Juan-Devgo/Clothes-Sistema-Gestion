import { Hono } from 'hono';
import type { Container } from '@/container';
import { errorResponse, type ErrorBody } from './http-errors';
import { originVerify, type OriginVerifyConfig } from './middleware/origin-verify';
import { sessionGuard } from './middleware/session-guard';
import { accountRoutes } from './routes/accounts';
import { authRoutes, PUBLIC_AUTH_PATHS } from './routes/auth';
import { customerRoutes } from './routes/customers';
import { dashboardRoutes } from './routes/dashboard';
import { detailRoutes } from './routes/details';
import { eventRoutes } from './routes/events';
import { locationRoutes } from './routes/locations';
import { paymentRoutes } from './routes/payments';
import { productRoutes } from './routes/products';
import { promoRoutes } from './routes/promos';
import { saleRoutes } from './routes/sales';
import { supplierRoutes } from './routes/suppliers';
import { supplyRoutes } from './routes/supplies';
import { sessionCookies } from './session-cookie';
import type { AppEnv } from './types';

export interface AppOptions {
  /** Cookie `Secure` (solo HTTPS). Activarlo en producción. */
  secureCookies?: boolean;
  /** Cabecera secreta de CloudFront; sin ella (desarrollo local) no se verifica el origen */
  originVerify?: OriginVerifyConfig;
}

const PUBLIC_PATHS: ReadonlySet<string> = new Set(PUBLIC_AUTH_PATHS.map((path) => `/api/auth${path}`));

/**
 * La API solo traduce HTTP ↔ casos de uso: lee la petición, llama al caso de
 * uso y convierte su resultado (o su error) en respuesta.
 */
export function createApp(container: Container, { secureCookies = false, originVerify: origin }: AppOptions = {}) {
  const cookies = sessionCookies({ secure: secureCookies, ttlMs: container.config.sessionTtlMs });

  const api = new Hono<AppEnv>()
    .use(sessionGuard(container.auth.authenticate, cookies, PUBLIC_PATHS))
    .route('/auth', authRoutes(container.auth, cookies))
    .route('/locations', locationRoutes(container.locations))
    .route('/suppliers', supplierRoutes(container.suppliers))
    .route('/supplies', supplyRoutes(container.supplies, container.orders))
    .route('/customers', customerRoutes(container.customers, container.customerEvents, container.accounts, container.sales))
    .route('/events', eventRoutes(container.events))
    .route('/products', productRoutes(container.products))
    .route('/promos', promoRoutes(container.promos))
    .route('/sales', saleRoutes(container.sales))
    .route('/accounts', accountRoutes(container.accounts, container.payments, container.details))
    .route('/payments', paymentRoutes(container.payments))
    .route('/details', detailRoutes(container.details))
    .route('/dashboard', dashboardRoutes(container.dashboard));

  const root = new Hono();
  // Antes de toda ruta (también /health): un middleware registrado después no correría
  if (origin) root.use(originVerify(origin));

  const app = root.get('/health', (c) => c.json({ status: 'ok' })).route('/api', api);

  app.onError((error, c) => errorResponse(c, error));
  app.notFound((c) =>
    c.json<ErrorBody>({ error: { code: 'NOT_FOUND', message: 'Ruta no encontrada.' } }, 404),
  );

  return app;
}

export type AppType = ReturnType<typeof createApp>;
