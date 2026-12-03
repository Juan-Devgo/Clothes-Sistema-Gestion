import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { createConfiguredApp, type ConfiguredApp } from '@/bootstrap';
import { loadEnv } from '@/config/env';
import { SQLITE_MIGRATIONS } from '@/infrastructure/persistence/sqlite/migrations';
import { credentials } from './support/test-app';

const BASE = { DATABASE_PATH: ':memory:', PHOTOS_DIR: '/tmp/clothes-bootstrap-test-photos' };

describe('createConfiguredApp', () => {
  let configured: ConfiguredApp | undefined;

  beforeEach(() => {
    spyOn(console, 'log').mockImplementation(() => undefined);
    spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await configured?.persistence.close();
    configured = undefined;
  });

  test('arma la app desde el entorno y migra al arrancar', async () => {
    configured = await createConfiguredApp(loadEnv(BASE));
    expect(await (await configured.app.request('/health')).json()).toEqual({ status: 'ok' });
    // Ya migrada: una segunda pasada no aplica nada
    expect(await configured.persistence.migrate()).toEqual([]);
  });

  test('con RUN_MIGRATIONS_ON_START=false no migra: se hace aparte', async () => {
    configured = await createConfiguredApp(loadEnv({ ...BASE, RUN_MIGRATIONS_ON_START: 'false' }));
    expect(await configured.persistence.migrate()).toEqual(SQLITE_MIGRATIONS.map((migration) => migration.name));
  });

  test('con ORIGIN_VERIFY_SECRET exige la cabecera de CloudFront', async () => {
    const secret = 'z'.repeat(32);
    configured = await createConfiguredApp(loadEnv({ ...BASE, ORIGIN_VERIFY_SECRET: secret }));
    expect((await configured.app.request('/health')).status).toBe(403);
    expect((await configured.app.request('/health', { headers: { 'x-origin-verify': secret } })).status).toBe(200);
  });

  test('cookie Secure solo en producción, salvo que se fuerce (Lambda)', async () => {
    const info = spyOn(console, 'info').mockImplementation(() => undefined);
    /** Registra con el código que el correo de consola escribe y devuelve la cookie del login */
    const sessionCookieOf = async (app: ConfiguredApp['app']) => {
      const post = (path: string, body: unknown) =>
        app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await post('/api/auth/register', credentials);
      const code = /Código: (\d{4})/.exec(String(info.mock.calls.at(-1)?.[0]))?.[1];
      await post('/api/auth/register/verify', { email: credentials.email, code });
      const login = await post('/api/auth/login', { email: credentials.email, password: credentials.password });
      return login.headers.get('set-cookie') ?? '';
    };

    configured = await createConfiguredApp(loadEnv(BASE));
    const local = await sessionCookieOf(configured.app);
    expect(local).toStartWith('clothes_session=');
    expect(local).not.toContain('Secure');
    await configured.persistence.close();

    configured = await createConfiguredApp(loadEnv(BASE), { secureCookies: true });
    expect(await sessionCookieOf(configured.app)).toContain('Secure');
  });
});
