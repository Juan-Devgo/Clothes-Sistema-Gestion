import { describe, expect, mock, spyOn, test } from 'bun:test';
import type { LambdaContext } from '@hono/aws-lambda';
import { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import { createLambdaHandler } from '@/lambda/lambda-handler';
import { cookiePairs, functionUrlEvent, type FunctionUrlRequest, type FunctionUrlResult } from '../support/function-url-event';
import { PNG } from '../support/memory-photo-storage';
import { createTestApp, credentials, lastCode } from '../support/test-app';

const SECRET = 'c'.repeat(48);
const ORIGIN = { 'x-origin-verify': SECRET };

const context: LambdaContext = {
  awsRequestId: 'req-1',
  callbackWaitsForEmptyEventLoop: false,
  functionName: 'clothes-api',
  functionVersion: '$LATEST',
  invokedFunctionArn: 'arn:aws:lambda:us-east-1:000000000000:function:clothes-api',
  memoryLimitInMB: '1024',
  logGroupName: '/aws/lambda/clothes-api',
  logStreamName: 'stream',
  getRemainingTimeInMillis: () => 30_000,
};

function setup() {
  const ctx = createTestApp({ secureCookies: true, originVerify: { header: 'x-origin-verify', secret: SECRET } });
  const migrate = mock(async () => ['0001_init.sql']);
  const handler = createLambdaHandler({ app: ctx.app, persistence: { migrate } });
  const send = async (request: FunctionUrlRequest) => (await handler(functionUrlEvent(request), context)) as FunctionUrlResult;
  /** Petición JSON que pasó por CloudFront */
  const sendJson = (method: string, path: string, body: unknown, extra: Partial<FunctionUrlRequest> = {}) =>
    send({
      method,
      path,
      headers: { ...ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...extra,
    });
  /** Registra, aprueba e inicia sesión; devuelve las cookies para los eventos siguientes */
  const signIn = async (): Promise<string[]> => {
    await sendJson('POST', '/api/auth/register', credentials);
    await sendJson('POST', '/api/auth/register/verify', { email: credentials.email, code: lastCode(ctx.mailer) });
    return cookiePairs(await sendJson('POST', '/api/auth/login', { email: credentials.email, password: credentials.password }));
  };
  return { ...ctx, handler, migrate, send, sendJson, signIn };
}

const parse = (result: FunctionUrlResult): unknown => JSON.parse(result.body);

describe('manejador de Lambda (eventos de la URL de la función)', () => {
  test('GET /health con la cabecera de CloudFront', async () => {
    const { send } = setup();
    const result = await send({ path: '/health', headers: ORIGIN });
    expect(result).toMatchObject({ statusCode: 200, isBase64Encoded: false });
    expect(result.headers?.['content-type']).toStartWith('application/json');
    expect(parse(result)).toEqual({ status: 'ok' });
  });

  test('sin la cabecera de CloudFront (la URL de la función directa): 403', async () => {
    const { send } = setup();
    expect((await send({ path: '/health' })).statusCode).toBe(403);
    expect((await send({ path: '/health', headers: { 'x-origin-verify': 'adivinado' } })).statusCode).toBe(403);
  });

  test('sesión de ida y vuelta: Set-Cookie llega en `cookies` y vuelve en `cookies`', async () => {
    const { sendJson, send, mailer } = setup();
    expect((await sendJson('POST', '/api/auth/register', credentials)).statusCode).toBe(202);
    const code = lastCode(mailer);
    expect((await sendJson('POST', '/api/auth/register/verify', { email: credentials.email, code })).statusCode).toBe(201);

    const login = await sendJson('POST', '/api/auth/login', { email: credentials.email, password: credentials.password });
    expect(login.statusCode).toBe(200);
    expect(login.headers?.['set-cookie']).toBeUndefined();
    expect(login.cookies).toHaveLength(1);
    expect(login.cookies?.[0]).toMatch(/^clothes_session=[^;]+;.*HttpOnly.*Secure.*SameSite=Lax/);

    const me = await send({ path: '/api/auth/me', headers: ORIGIN, cookies: cookiePairs(login) });
    expect(me.statusCode).toBe(200);
    expect(parse(me)).toMatchObject({ data: { email: credentials.email } });

    expect((await send({ path: '/api/auth/me', headers: ORIGIN })).statusCode).toBe(401);
  });

  test('un cuerpo JSON en base64 se decodifica', async () => {
    const { sendJson } = setup();
    const result = await sendJson('POST', '/api/auth/login', { email: 'nadie@example.com', password: 'secreta-123' }, {
      base64: true,
    });
    expect(result.statusCode).toBe(401);
  });

  test('la cadena de consulta llega a la ruta', async () => {
    const { sendJson, send, signIn } = setup();
    const cookies = await signIn();
    for (const name of ['Telas SAS', 'Botones Ltda']) {
      await sendJson('POST', '/api/suppliers', { name, offeredProducts: 'Insumos' }, { cookies });
    }

    const page = await send({ path: '/api/suppliers', query: 'search=Botones&pageSize=5', headers: ORIGIN, cookies });
    expect(parse(page)).toMatchObject({ total: 1, pageSize: 5, data: [{ name: 'Botones Ltda' }] });
  });

  test('fotos: el cuerpo binario llega en base64 y la respuesta binaria sale en base64', async () => {
    const { sendJson, send, signIn } = setup();
    const cookies = await signIn();
    const created = await sendJson('POST', '/api/products', { name: 'Blusa', priceMinor: 5_000_000 }, { cookies });
    const { id } = (parse(created) as { data: { id: string } }).data;
    const path = `/api/products/${id}/photo`;

    const uploaded = await send({ method: 'PUT', path, headers: { ...ORIGIN, 'content-type': 'image/png' }, cookies, body: PNG });
    expect(uploaded.statusCode).toBe(200);

    const served = await send({ path, headers: ORIGIN, cookies });
    expect(served).toMatchObject({ statusCode: 200, isBase64Encoded: true });
    expect(served.headers?.['content-type']).toBe('image/png');
    expect(new Uint8Array(Buffer.from(served.body, 'base64'))).toEqual(PNG);
  });

  test('la acción migrate aplica las migraciones; una petición HTTP nunca la dispara', async () => {
    const { handler, migrate } = setup();
    spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await handler({ action: 'migrate' }, context)).toEqual({ applied: ['0001_init.sql'] });
    expect(migrate).toHaveBeenCalledTimes(1);

    const http = (await handler({ ...functionUrlEvent({ path: '/health', headers: ORIGIN }), action: 'migrate' }, context)) as FunctionUrlResult;
    expect(http.statusCode).toBe(200);
    expect(migrate).toHaveBeenCalledTimes(1);
  });
});

describe('adaptador de Hono para la URL de la función', () => {
  test('varias Set-Cookie salen como elementos separados de `cookies`', async () => {
    const app = new Hono().get('/', (c) => {
      setCookie(c, 'a', '1', { path: '/' });
      setCookie(c, 'b', '2', { path: '/', httpOnly: true });
      return c.text('ok');
    });
    const handler = createLambdaHandler({ app, persistence: { migrate: async () => [] } });
    const result = (await handler(functionUrlEvent({ path: '/' }), context)) as FunctionUrlResult;
    expect(result.cookies).toEqual(['a=1; Path=/', 'b=2; Path=/; HttpOnly']);
    expect(result.headers?.['set-cookie']).toBeUndefined();
  });
});
