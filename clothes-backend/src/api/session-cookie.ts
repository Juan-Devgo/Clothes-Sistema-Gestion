import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { CookieOptions } from 'hono/utils/cookie';

export const SESSION_COOKIE = 'clothes_session';

export interface SessionCookieConfig {
  /** `Secure`: solo por HTTPS. Activo en producción. */
  secure: boolean;
  ttlMs: number;
}

/**
 * Cookie de sesión: `HttpOnly` (el JS de la página no la lee) y `SameSite=Lax`
 * (no viaja en peticiones que otro sitio dispare con POST).
 */
export function sessionCookies({ secure, ttlMs }: SessionCookieConfig) {
  const base: CookieOptions = { httpOnly: true, sameSite: 'Lax', path: '/', secure };

  return {
    read: (c: Context): string | undefined => getCookie(c, SESSION_COOKIE),
    write: (c: Context, token: string) =>
      setCookie(c, SESSION_COOKIE, token, { ...base, maxAge: Math.floor(ttlMs / 1000) }),
    clear: (c: Context) => deleteCookie(c, SESSION_COOKIE, base),
  };
}

export type SessionCookies = ReturnType<typeof sessionCookies>;
