import type { MiddlewareHandler } from 'hono';
import type { Container } from '@/container';
import type { SessionCookies } from '../session-cookie';
import type { AppEnv } from '../types';

/**
 * Protege toda la API salvo las rutas de `publicPaths`: una ruta nueva nace
 * protegida. Deja la sesión en `c.var.auth`.
 */
export function sessionGuard(
  authenticate: Container['auth']['authenticate'],
  cookies: SessionCookies,
  publicPaths: ReadonlySet<string>,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!publicPaths.has(c.req.path)) {
      c.set('auth', await authenticate.execute(cookies.read(c)));
    }
    await next();
  };
}
