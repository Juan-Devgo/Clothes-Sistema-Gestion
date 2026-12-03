import type { LambdaContext } from '@hono/aws-lambda';
import type { InvocationHandler } from './lambda-handler';

/** Versión de la Runtime API de Lambda (la única que existe) */
const API_VERSION = '2018-06-01';

/** Cabecera con la que se clasifica un error ante Lambda */
const ERROR_TYPE_HEADER = 'Lambda-Runtime-Function-Error-Type';

/** Una invocación pendiente: su id, el evento y el contexto para el manejador */
export interface Invocation {
  requestId: string;
  event: unknown;
  context: LambdaContext;
}

/** Error en el formato que Lambda muestra al que invocó y en CloudWatch */
export interface ErrorPayload {
  errorType: string;
  errorMessage: string;
  stackTrace: string[];
}

export interface RuntimeOptions {
  /** `host:puerto` de la Runtime API (`AWS_LAMBDA_RUNTIME_API`) */
  api: string;
  /** Variables del proceso: datos del contexto y `_X_AMZN_TRACE_ID` (por defecto, `process.env`) */
  env?: Record<string, string | undefined>;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  /** Hora actual en milisegundos, para el tiempo restante */
  now?: () => number;
}

export function errorPayload(error: unknown): ErrorPayload {
  const failure = error instanceof Error ? error : new Error(String(error));
  return {
    errorType: failure.name,
    errorMessage: failure.message,
    stackTrace: failure.stack?.split('\n').slice(1).map((line) => line.trim()) ?? [],
  };
}

/**
 * Cliente mínimo de la Runtime API de Lambda para un runtime propio
 * (`provided.al2023`): pide la siguiente invocación, entrega su resultado o su
 * error y reporta los errores de arranque.
 * https://docs.aws.amazon.com/lambda/latest/dg/runtimes-api.html
 */
export class LambdaRuntime {
  private readonly base: string;
  private readonly env: Record<string, string | undefined>;
  private readonly request: (input: string, init?: RequestInit) => Promise<Response>;
  private readonly now: () => number;

  constructor({ api, env = process.env, fetch: request = fetch, now = Date.now }: RuntimeOptions) {
    this.base = `http://${api}/${API_VERSION}/runtime`;
    this.env = env;
    this.request = request;
    this.now = now;
  }

  /** Espera (long polling) la siguiente invocación */
  async next(): Promise<Invocation> {
    const response = await this.request(`${this.base}/invocation/next`);
    if (!response.ok) throw new Error(`La Runtime API respondió ${response.status} al pedir la siguiente invocación`);

    const requestId = response.headers.get('lambda-runtime-aws-request-id');
    if (!requestId) throw new Error('La Runtime API no envió el id de la invocación');

    // El SDK de AWS lo lee para propagar la traza de X-Ray
    const trace = response.headers.get('lambda-runtime-trace-id');
    if (trace) this.env._X_AMZN_TRACE_ID = trace;
    else delete this.env._X_AMZN_TRACE_ID;

    const deadline = Number(response.headers.get('lambda-runtime-deadline-ms') ?? 0);
    const context: LambdaContext = {
      awsRequestId: requestId,
      invokedFunctionArn: response.headers.get('lambda-runtime-invoked-function-arn') ?? '',
      functionName: this.env.AWS_LAMBDA_FUNCTION_NAME ?? '',
      functionVersion: this.env.AWS_LAMBDA_FUNCTION_VERSION ?? '',
      memoryLimitInMB: this.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE ?? '',
      logGroupName: this.env.AWS_LAMBDA_LOG_GROUP_NAME ?? '',
      logStreamName: this.env.AWS_LAMBDA_LOG_STREAM_NAME ?? '',
      callbackWaitsForEmptyEventLoop: false,
      getRemainingTimeInMillis: () => Math.max(0, deadline - this.now()),
    };
    return { requestId, event: await response.json(), context };
  }

  /** Entrega el resultado; si Lambda lo rechaza (p. ej. más de 6 MB), lo reporta como error */
  async respond(requestId: string, result: unknown): Promise<void> {
    const response = await this.post(`/invocation/${requestId}/response`, result ?? null);
    if (response.ok) return;

    const error = new Error(`Lambda rechazó la respuesta (${response.status}): ${await response.text()}`);
    console.error(`Invocación ${requestId}:`, error);
    await this.fail(requestId, error);
  }

  /** Reporta que la invocación falló */
  async fail(requestId: string, error: unknown): Promise<void> {
    const response = await this.post(`/invocation/${requestId}/error`, errorPayload(error), 'Unhandled');
    if (!response.ok) console.error(`Lambda rechazó el error de la invocación ${requestId} (${response.status})`);
  }

  /** Reporta que la función no pudo arrancar; queda también en CloudWatch */
  async initError(error: unknown): Promise<void> {
    console.error('La función no pudo arrancar:', error);
    const response = await this.post('/init/error', errorPayload(error), 'Runtime.InitError');
    if (!response.ok) console.error(`Lambda rechazó el error de arranque (${response.status})`);
  }

  /** Atiende invocaciones una tras otra hasta que `signal` se cancele (en Lambda, nunca) */
  async serve(handler: InvocationHandler, signal?: AbortSignal): Promise<void> {
    while (!signal?.aborted) {
      const { requestId, event, context } = await this.next();
      let result: unknown;
      try {
        result = await handler(event, context);
      } catch (error) {
        console.error(`Invocación ${requestId}:`, error);
        await this.fail(requestId, error);
        continue;
      }
      await this.respond(requestId, result);
    }
  }

  private post(path: string, body: unknown, errorType?: string): Promise<Response> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (errorType) headers[ERROR_TYPE_HEADER] = errorType;
    return this.request(`${this.base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  }
}

/**
 * Arranca el runtime: carga el manejador (lo que falle al cargarlo se reporta
 * como error de arranque, no como un 502 mudo) y atiende invocaciones.
 * Devuelve `false` si no pudo arrancar.
 */
export async function runLambda(
  runtime: LambdaRuntime,
  load: () => Promise<InvocationHandler>,
  signal?: AbortSignal,
): Promise<boolean> {
  let handler: InvocationHandler;
  try {
    handler = await load();
  } catch (error) {
    await runtime.initError(error);
    return false;
  }
  await runtime.serve(handler, signal);
  return true;
}
