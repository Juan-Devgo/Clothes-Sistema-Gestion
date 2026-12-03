import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { originVerify } from '@/api/middleware/origin-verify';
import { createTestApp, json } from '../support/test-app';

const SECRET = 's'.repeat(40);
const ORIGIN = { header: 'x-origin-verify', secret: SECRET };

describe('verificación del origen (CloudFront)', () => {
  const { app } = createTestApp({ originVerify: ORIGIN });

  test('sin la cabecera: 403, también en /health y en rutas públicas', async () => {
    for (const response of [
      await app.request('/health'),
      await app.request('/api/auth/login', json('POST', { email: 'a@b.co', password: 'x' })),
      await app.request('/no-existe'),
    ]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: { code: 'FORBIDDEN', message: 'Acceso no permitido.' } });
    }
  });

  test('con un valor equivocado (más corto, más largo o vacío): 403', async () => {
    for (const value of ['', SECRET.slice(1), `${SECRET}x`, 't'.repeat(40)]) {
      const response = await app.request('/health', { headers: { 'x-origin-verify': value } });
      expect(response.status).toBe(403);
    }
  });

  test('con el secreto pasa, sin importar mayúsculas en el nombre de la cabecera', async () => {
    const response = await app.request('/health', { headers: { 'X-Origin-Verify': SECRET } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });

    const guarded = await app.request('/api/auth/me', { headers: { 'x-origin-verify': SECRET } });
    expect(guarded.status).toBe(401);
  });

  test('sin configurar (desarrollo local) no se verifica', async () => {
    const local = createTestApp();
    expect((await local.app.request('/health')).status).toBe(200);
  });

  test('el middleware usa la cabecera configurada', async () => {
    const custom = new Hono().use(originVerify({ header: 'x-otra', secret: SECRET })).get('/', (c) => c.text('ok'));
    expect((await custom.request('/', { headers: { 'x-origin-verify': SECRET } })).status).toBe(403);
    expect((await custom.request('/', { headers: { 'x-otra': SECRET } })).status).toBe(200);
  });
});
