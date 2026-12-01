import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ControlPanelLayout } from '@/components/layout/control-panel-layout';
import { Spinner } from '@/components/ui/fallback';
import { meQuery } from '@/features/auth/api';
import { ChangePasswordPage } from '@/features/auth/pages/change-password-page';
import { LoginPage } from '@/features/auth/pages/login-page';
import { RegisterPage } from '@/features/auth/pages/register-page';
import { ResetPasswordPage } from '@/features/auth/pages/reset-password-page';
import { HOME } from '@/features/auth/redirect';
import { CustomersPage } from '@/features/customers/customers-page';
import { EventsPage } from '@/features/events/events-page';
import { ProductsPage } from '@/features/products/products-page';
import { dashboardSearchRoute } from '@/features/dashboard/api';
import { DashboardPage } from '@/features/dashboard/dashboard-page';
import { PromosPage } from '@/features/promos/promos-page';
import { SalesPage } from '@/features/sales/sales-page';
import { SuppliersPage } from '@/features/suppliers/suppliers-page';
import { SuppliesPage } from '@/features/supplies/supplies-page';
import { tableSearchRoute } from '@/lib/table-search';
import { NotFoundPage, RouteErrorPage } from '@/pages/status-pages';

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/control-panel', replace: true });
  },
});

/** Páginas de acceso: con sesión no tienen sentido, van al panel */
async function guestOnly({ context }: { context: RouterContext }) {
  const user = await context.queryClient.ensureQueryData(meQuery);
  if (user) throw redirect({ to: HOME, replace: true });
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  /** `?from=`: a dónde volver después de entrar (lo valida `safeRedirect`) */
  validateSearch: (search: Record<string, unknown>): { from?: string } =>
    typeof search.from === 'string' ? { from: search.from } : {},
  beforeLoad: guestOnly,
  component: LoginPage,
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  beforeLoad: guestOnly,
  component: RegisterPage,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  beforeLoad: guestOnly,
  component: ResetPasswordPage,
});

/**
 * Layout del panel. Sin sesión, todo el panel redirige a `/login` recordando
 * la página pedida. Reemplaza `proxy.ts` de la app anterior.
 */
const controlPanelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/control-panel',
  beforeLoad: async ({ context, location }) => {
    const user = await context.queryClient.ensureQueryData(meQuery);
    if (!user) throw redirect({ to: '/login', search: { from: location.href }, replace: true });
    return { user };
  },
  component: ControlPanelLayout,
  pendingComponent: () => <Spinner message="Cargando Panel de Control..." />,
});

const changePasswordRoute = createRoute({
  getParentRoute: () => controlPanelRoute,
  path: 'change-password',
  component: ChangePasswordPage,
});

const dashboardRoute = createRoute({
  getParentRoute: () => controlPanelRoute,
  path: '/',
  ...dashboardSearchRoute,
  component: DashboardPage,
});

/** Sección con tabla del servidor: búsqueda, orden y página en la URL */
function tableModule<const P extends string>(path: P, component: () => ReactNode) {
  return createRoute({ getParentRoute: () => controlPanelRoute, path, ...tableSearchRoute, component });
}

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  registerRoute,
  resetPasswordRoute,
  controlPanelRoute.addChildren([
    dashboardRoute,
    changePasswordRoute,
    tableModule('customers', CustomersPage),
    tableModule('products', ProductsPage),
    tableModule('sales', SalesPage),
    tableModule('promos', PromosPage),
    tableModule('events', EventsPage),
    tableModule('suppliers', SuppliersPage),
    tableModule('supplies', SuppliesPage),
  ]),
]);

interface Options extends RouterContext {
  /** En tests: `createMemoryHistory`. En la app: el historial del navegador. */
  history?: RouterHistory;
}

export function createAppRouter({ queryClient, history }: Options) {
  return createRouter({
    routeTree,
    history,
    context: { queryClient },
    defaultPreload: 'intent',
    // Los datos los cachea TanStack Query; el router no guarda copia propia.
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: RouteErrorPage,
    defaultNotFoundComponent: NotFoundPage,
    scrollRestoration: true,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
