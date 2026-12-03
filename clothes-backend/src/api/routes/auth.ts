import { Hono } from 'hono';
import * as z from 'zod';
import type { Container } from '@/container';
import { readJson } from '../request';
import type { SessionCookies } from '../session-cookie';
import type { AppEnv } from '../types';

// Solo la forma; las reglas y sus mensajes están en `domain/auth/credentials.ts`.
const required = z.string('Campo requerido');
const email = z.string('Ingrese un correo electrónico válido');

const registerBody = z.object({ username: required, email, password: required, passwordConfirm: required });
const loginBody = z.object({ email, password: required });
const emailBody = z.object({ email });
const codeBody = z.object({ email, code: required });
const resetBody = z.object({ email, code: required, newPassword: required, newPasswordConfirm: required });
const changeBody = z.object({ currentPassword: required, password: required, passwordConfirm: required });

/** Rutas de `/api/auth` que no piden sesión (el resto sí) */
export const PUBLIC_AUTH_PATHS = [
  '/register',
  '/register/verify',
  '/login',
  '/logout',
  '/password/forgot',
  '/password/verify-code',
  '/password/reset',
] as const;

export function authRoutes(useCases: Container['auth'], cookies: SessionCookies) {
  return new Hono<AppEnv>()
    .post('/register', async (c) => {
      const result = await useCases.register.execute(await readJson(c, registerBody));
      return c.json({ data: result }, 202);
    })
    .post('/register/verify', async (c) => {
      const user = await useCases.verifyRegistration.execute(await readJson(c, codeBody));
      return c.json({ data: user }, 201);
    })
    .post('/login', async (c) => {
      const { token, user } = await useCases.login.execute(await readJson(c, loginBody));
      cookies.write(c, token);
      return c.json({ data: user });
    })
    .post('/logout', async (c) => {
      await useCases.logout.execute(cookies.read(c));
      cookies.clear(c);
      return c.body(null, 204);
    })
    .get('/me', (c) => c.json({ data: c.var.auth.user }))
    .post('/password/forgot', async (c) => {
      const result = await useCases.requestPasswordReset.execute(await readJson(c, emailBody));
      return c.json({ data: result }, 202);
    })
    .post('/password/verify-code', async (c) => {
      await useCases.verifyPasswordResetCode.execute(await readJson(c, codeBody));
      return c.json({ data: { valid: true } });
    })
    .post('/password/reset', async (c) => {
      await useCases.resetPassword.execute(await readJson(c, resetBody));
      return c.body(null, 204);
    })
    .post('/password/change', async (c) => {
      await useCases.changePassword.execute(c.var.auth, await readJson(c, changeBody));
      return c.body(null, 204);
    });
}
