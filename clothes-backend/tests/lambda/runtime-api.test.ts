import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { errorPayload, LambdaRuntime, runLambda } from '@/lambda/runtime-api';
import { FakeLambdaRuntime } from '../support/fake-lambda-runtime';

describe('runtime de Lambda contra una Runtime API falsa', () => {
  let fake: FakeLambdaRuntime;
  let env: Record<string, string | undefined>;
  let runtime: LambdaRuntime;

  beforeEach(() => {
    spyOn(console, 'error').mockImplementation(() => undefined);
    fake = new FakeLambdaRuntime({ maxResponseBytes: 1_000 });
    env = { AWS_LAMBDA_FUNCTION_NAME: 'clothes-api', AWS_LAMBDA_FUNCTION_MEMORY_SIZE: '1024' };
    runtime = new LambdaRuntime({ api: fake.api, env });
  });

  afterEach(async () => {
    await fake.stop();
  });

  test('pide la siguiente invocación y entrega el resultado del manejador', async () => {
    const outcome = fake.invoke({ hola: 'mundo' });
    await runtime.serve(async (event, context) => ({
      event,
      requestId: context.awsRequestId,
      functionName: context.functionName,
      memory: context.memoryLimitInMB,
      arn: context.invokedFunctionArn,
      remaining: context.getRemainingTimeInMillis(),
      trace: env._X_AMZN_TRACE_ID,
    }), fake.signal);

    const { kind, body } = (await outcome) as { kind: string; body: Record<string, unknown> };
    expect(kind).toBe('response');
    expect(body).toMatchObject({
      event: { hola: 'mundo' },
      requestId: 'req-1',
      functionName: 'clothes-api',
      memory: '1024',
      arn: 'arn:aws:lambda:us-east-1:000000000000:function:clothes-api',
      trace: 'Root=1-00000000-req-1',
    });
    expect(body.remaining).toBeGreaterThan(25_000);
  });

  test('un error del manejador se reporta y el bucle sigue con la siguiente', async () => {
    const failed = fake.invoke({ n: 1 });
    const ok = fake.invoke({ n: 2 });
    await runtime.serve(async (event) => {
      if ((event as { n: number }).n === 1) throw new TypeError('se rompió');
      return { ok: true };
    }, fake.signal);

    expect(await failed).toMatchObject({
      kind: 'error',
      errorType: 'Unhandled',
      body: { errorType: 'TypeError', errorMessage: 'se rompió' },
    });
    expect(await ok).toEqual({ kind: 'response', body: { ok: true } });
  });

  test('un resultado sin valor se entrega como null', async () => {
    const outcome = fake.invoke({});
    await runtime.serve(async () => undefined, fake.signal);
    expect(await outcome).toEqual({ kind: 'response', body: null });
  });

  test('una respuesta que Lambda rechaza (demasiado grande) se reporta como error', async () => {
    const outcome = fake.invoke({});
    await runtime.serve(async () => ({ body: 'x'.repeat(2_000) }), fake.signal);
    expect(await outcome).toMatchObject({
      kind: 'error',
      body: { errorMessage: expect.stringContaining('Lambda rechazó la respuesta (413)') },
    });
  });

  test('un error al cargar el manejador se reporta como error de arranque', async () => {
    const started = await runLambda(runtime, () => Promise.reject(new Error('Variables de entorno inválidas')));
    expect(started).toBe(false);
    expect(fake.initErrors).toEqual([
      {
        errorType: 'Runtime.InitError',
        body: expect.objectContaining({ errorType: 'Error', errorMessage: 'Variables de entorno inválidas' }),
      },
    ]);
  });

  test('con el manejador cargado atiende invocaciones', async () => {
    const outcome = fake.invoke({ ping: true });
    expect(await runLambda(runtime, async () => async () => 'pong', fake.signal)).toBe(true);
    expect(await outcome).toEqual({ kind: 'response', body: 'pong' });
  });
});

describe('fallas de la Runtime API', () => {
  const stub = (response: Response) => new LambdaRuntime({ api: 'localhost:1', env: {}, fetch: async () => response });

  test('si no entrega la siguiente invocación, el bucle termina con error', async () => {
    await expect(stub(new Response('caída', { status: 500 })).next()).rejects.toThrow('respondió 500');
  });

  test('una invocación sin id es un error', async () => {
    await expect(stub(Response.json({})).next()).rejects.toThrow('no envió el id');
  });

  test('sin traza se borra la de la invocación anterior', async () => {
    const env: Record<string, string | undefined> = { _X_AMZN_TRACE_ID: 'vieja' };
    const runtime = new LambdaRuntime({
      api: 'localhost:1',
      env,
      fetch: async () => Response.json({}, { headers: { 'Lambda-Runtime-Aws-Request-Id': 'r1' } }),
      now: () => 0,
    });
    const { context } = await runtime.next();
    expect(env._X_AMZN_TRACE_ID).toBeUndefined();
    expect(context.getRemainingTimeInMillis()).toBe(0);
  });
});

describe('errorPayload', () => {
  test('un valor que no es Error se vuelve mensaje', () => {
    expect(errorPayload('texto')).toMatchObject({ errorType: 'Error', errorMessage: 'texto' });
  });

  test('la pila va sin la primera línea (el mensaje)', () => {
    const payload = errorPayload(new RangeError('fuera'));
    expect(payload.errorType).toBe('RangeError');
    expect(payload.stackTrace[0]).toStartWith('at ');
  });
});
