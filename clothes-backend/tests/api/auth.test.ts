import { beforeEach, describe, expect, test } from 'bun:test';
import {
  createTestApp,
  credentials,
  json,
  lastCode,
  sessionCookie,
  signIn,
  type TestApp,
} from '../support/test-app';

let ctx: TestApp;

beforeEach(() => {
  ctx = createTestApp();
});

const errorOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string; message: string; fieldErrors?: Record<string, string[]> } }).error;

describe('registro', () => {
  test('POST /register responde 202 y envía el código al administrador', async () => {
    const res = await ctx.app.request('/api/auth/register', json('POST', credentials));

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({
      data: { email: 'ana@example.com', expiresAt: '2026-07-01T15:15:00.000Z' },
    });
    expect(ctx.mailer.sent[0]?.to).toBe('admin@example.com');
  });

  test('POST /register/verify crea el usuario sin abrir sesión', async () => {
    await ctx.app.request('/api/auth/register', json('POST', credentials));
    const res = await ctx.app.request(
      '/api/auth/register/verify',
      json('POST', { email: 'ana@example.com', code: lastCode(ctx.mailer) }),
    );

    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(body.data).toMatchObject({ username: 'Vendedora Uno', email: 'ana@example.com' });
    expect(body.data).not.toHaveProperty('passwordHash');
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  test('código incorrecto responde 422 con el error en el campo', async () => {
    await ctx.app.request('/api/auth/register', json('POST', credentials));
    const res = await ctx.app.request('/api/auth/register/verify', json('POST', { email: 'ana@example.com', code: '0000' }));

    expect(res.status).toBe(422);
    expect(await errorOf(res)).toEqual({
      code: 'VALIDATION',
      message: 'Código inválido o expirado.',
      fieldErrors: { code: ['Código inválido o expirado.'] },
    });
  });

  test('si el correo no sale responde 502', async () => {
    ctx.mailer.failNext = true;
    const res = await ctx.app.request('/api/auth/register', json('POST', credentials));

    expect(res.status).toBe(502);
    expect((await errorOf(res)).message).toBe('Error enviando el correo de verificación.');
  });
});

describe('login, sesión y logout', () => {
  test('login pone una cookie httpOnly y /me devuelve el usuario', async () => {
    const cookie = await signIn(ctx);

    const me = await ctx.app.request('/api/auth/me', { headers: { Cookie: cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as { data: { email: string } }).data.email).toBe('ana@example.com');
  });

  test('la cookie es httpOnly, SameSite=Lax, de ruta raíz y con vencimiento', async () => {
    await signIn(ctx);
    const res = await ctx.app.request(
      '/api/auth/login',
      json('POST', { email: credentials.email, password: credentials.password }),
    );

    const header = res.headers.getSetCookie()[0] ?? '';
    expect(header).toMatch(/^clothes_session=[^;]+;/);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Path=/');
    expect(header).toContain('Max-Age=86400');
    expect(header).not.toContain('Secure');
  });

  test('en producción la cookie lleva Secure', async () => {
    const secure = createTestApp({ secureCookies: true });
    await signIn(secure);
    const res = await secure.app.request(
      '/api/auth/login',
      json('POST', { email: credentials.email, password: credentials.password }),
    );

    expect(res.headers.getSetCookie()[0]).toContain('Secure');
  });

  test('credenciales incorrectas responden 401 sin cookie', async () => {
    await signIn(ctx);
    const res = await ctx.app.request('/api/auth/login', json('POST', { email: credentials.email, password: 'otra-clave' }));

    expect(res.status).toBe(401);
    expect(await errorOf(res)).toEqual({ code: 'UNAUTHORIZED', message: 'Correo o contraseña incorrectos.' });
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  test('demasiados intentos responden 429', async () => {
    await signIn(ctx);
    let res: Response | undefined;
    for (let i = 0; i < 6; i++) {
      res = await ctx.app.request('/api/auth/login', json('POST', { email: credentials.email, password: 'otra-clave' }));
    }

    expect(res?.status).toBe(429);
    expect((await errorOf(res!)).code).toBe('TOO_MANY_REQUESTS');
  });

  test('/me sin sesión responde 401', async () => {
    const res = await ctx.app.request('/api/auth/me');

    expect(res.status).toBe(401);
    expect(await errorOf(res)).toEqual({ code: 'UNAUTHORIZED', message: 'No hay sesión activa.' });
  });

  test('logout borra la sesión y la cookie', async () => {
    const cookie = await signIn(ctx);
    const res = await ctx.app.request('/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } });

    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie()[0]).toMatch(/^clothes_session=;.*Max-Age=0/);
    expect((await ctx.app.request('/api/auth/me', { headers: { Cookie: cookie } })).status).toBe(401);
  });

  test('logout sin sesión también responde 204', async () => {
    expect((await ctx.app.request('/api/auth/logout', { method: 'POST' })).status).toBe(204);
  });

  test('la sesión vence', async () => {
    const cookie = await signIn(ctx);
    ctx.clock.advance(24 * 60 * 60_000);

    expect((await ctx.app.request('/api/auth/me', { headers: { Cookie: cookie } })).status).toBe(401);
  });
});

describe('contraseñas', () => {
  test('recuperar: forgot → verify-code → reset, y la clave nueva sirve', async () => {
    const oldCookie = await signIn(ctx);

    const forgot = await ctx.app.request('/api/auth/password/forgot', json('POST', { email: credentials.email }));
    expect(forgot.status).toBe(202);
    const code = lastCode(ctx.mailer);
    expect(ctx.mailer.sent.at(-1)?.to).toBe('ana@example.com');

    const verify = await ctx.app.request('/api/auth/password/verify-code', json('POST', { email: credentials.email, code }));
    expect(verify.status).toBe(200);
    expect(await verify.json()).toEqual({ data: { valid: true } });

    const reset = await ctx.app.request(
      '/api/auth/password/reset',
      json('POST', { email: credentials.email, code, newPassword: 'nueva-clave', newPasswordConfirm: 'nueva-clave' }),
    );
    expect(reset.status).toBe(204);

    expect((await ctx.app.request('/api/auth/me', { headers: { Cookie: oldCookie } })).status).toBe(401);
    const login = await ctx.app.request('/api/auth/login', json('POST', { email: credentials.email, password: 'nueva-clave' }));
    expect(login.status).toBe(200);
  });

  test('forgot con un correo desconocido responde igual', async () => {
    const res = await ctx.app.request('/api/auth/password/forgot', json('POST', { email: 'nadie@example.com' }));

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ data: { email: 'nadie@example.com' } });
    expect(ctx.mailer.sent).toHaveLength(0);
  });

  test('cambiar con sesión exige la actual y conserva la sesión', async () => {
    const cookie = await signIn(ctx);

    const wrong = await ctx.app.request(
      '/api/auth/password/change',
      json('POST', { currentPassword: 'no-es-esta', password: 'nueva-clave', passwordConfirm: 'nueva-clave' }, { Cookie: cookie }),
    );
    expect(wrong.status).toBe(422);

    const ok = await ctx.app.request(
      '/api/auth/password/change',
      json('POST', { currentPassword: credentials.password, password: 'nueva-clave', passwordConfirm: 'nueva-clave' }, { Cookie: cookie }),
    );
    expect(ok.status).toBe(204);
    expect((await ctx.app.request('/api/auth/me', { headers: { Cookie: cookie } })).status).toBe(200);
  });

  test('cambiar sin sesión responde 401', async () => {
    const res = await ctx.app.request(
      '/api/auth/password/change',
      json('POST', { currentPassword: 'secreta-123', password: 'nueva-clave', passwordConfirm: 'nueva-clave' }),
    );
    expect(res.status).toBe(401);
  });
});

describe('protección de la API', () => {
  test('las rutas de negocio piden sesión', async () => {
    const res = await ctx.app.request('/api/locations');

    expect(res.status).toBe(401);
    expect((await errorOf(res)).code).toBe('UNAUTHORIZED');
  });

  test('con sesión pasan', async () => {
    const cookie = await signIn(ctx);
    expect((await ctx.app.request('/api/locations', { headers: { Cookie: cookie } })).status).toBe(200);
  });

  test('/health es pública', async () => {
    expect((await ctx.app.request('/health')).status).toBe(200);
  });

  test('un cuerpo que no se envía como JSON se rechaza (defensa CSRF)', async () => {
    const res = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ email: credentials.email, password: credentials.password }),
    });

    expect(res.status).toBe(415);
    expect((await errorOf(res)).code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  test('un token de sesión inventado no pasa', async () => {
    const res = await ctx.app.request('/api/locations', { headers: { Cookie: 'clothes_session=inventado' } });
    expect(res.status).toBe(401);
  });

  test('sessionCookie solo toma la cookie de sesión', async () => {
    const cookie = await signIn(ctx);
    expect(cookie).toMatch(/^clothes_session=[A-Za-z0-9_-]+$/);
    expect(() => sessionCookie(new Response(null))).toThrow();
  });
});
