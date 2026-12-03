import type { Server } from 'bun';

/** Lo que el runtime entregó para una invocación */
export type Outcome =
  | { kind: 'response'; body: unknown }
  | { kind: 'error'; errorType: string | null; body: unknown };

interface Pending {
  requestId: string;
  event: unknown;
  settle: (outcome: Outcome) => void;
}

const PREFIX = '/2018-06-01/runtime';
const INVOCATION = /^\/2018-06-01\/runtime\/invocation\/([^/]+)\/(response|error)$/;

/**
 * Runtime API de Lambda falsa (Bun.serve en un puerto libre): entrega los
 * eventos encolados a `invocation/next` (esperando si no hay), registra
 * respuestas, errores y errores de arranque. `signal` se cancela cuando cada
 * evento encolado tuvo su resultado, antes de contestar ese último POST: así
 * el bucle del runtime se detiene sin pedir otra invocación.
 */
export class FakeLambdaRuntime {
  readonly initErrors: { errorType: string | null; body: unknown }[] = [];
  readonly server: Server<undefined>;
  private readonly queue: Pending[] = [];
  private readonly waiting = new Map<string, Pending>();
  private readonly waiters: ((pending: Pending | undefined) => void)[] = [];
  private readonly idle = new AbortController();
  /** Al detenerse, suelta las peticiones `next` que esperan (si no, el servidor no termina) */
  private readonly closing = new AbortController();
  private sequence = 0;

  constructor(private readonly options: { maxResponseBytes?: number } = {}) {
    this.server = Bun.serve({ port: 0, fetch: (request) => this.handle(request) });
  }

  /** `host:puerto`, como `AWS_LAMBDA_RUNTIME_API` */
  get api(): string {
    return `${this.server.hostname}:${this.server.port}`;
  }

  get signal(): AbortSignal {
    return this.idle.signal;
  }

  /** Encola una invocación; la promesa trae lo que el runtime entregó */
  invoke(event: unknown): Promise<Outcome> {
    this.sequence += 1;
    const requestId = `req-${this.sequence}`;
    return new Promise((settle) => {
      const pending = { requestId, event, settle };
      const waiter = this.waiters.shift();
      if (waiter) waiter(pending);
      else this.queue.push(pending);
      this.waiting.set(requestId, pending);
    });
  }

  stop(): Promise<void> {
    this.closing.abort();
    return this.server.stop(true);
  }

  private async handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === `${PREFIX}/invocation/next`) return this.next();

    const body = await request.text();
    const errorType = request.headers.get('lambda-runtime-function-error-type');
    if (request.method === 'POST' && pathname === `${PREFIX}/init/error`) {
      this.initErrors.push({ errorType, body: JSON.parse(body) });
      return Response.json({ status: 'OK' }, { status: 202 });
    }

    const [, requestId = '', kind] = INVOCATION.exec(pathname) ?? [];
    const pending = this.waiting.get(requestId);
    if (request.method !== 'POST' || !pending) return Response.json({ errorType: 'InvalidRequestID' }, { status: 400 });

    if (kind === 'response' && body.length > (this.options.maxResponseBytes ?? Infinity)) {
      return Response.json({ errorType: 'RequestEntityTooLarge' }, { status: 413 });
    }
    this.waiting.delete(requestId);
    const parsed: unknown = JSON.parse(body);
    if (this.waiting.size === 0) this.idle.abort();
    pending.settle(kind === 'response' ? { kind: 'response', body: parsed } : { kind: 'error', errorType, body: parsed });
    return Response.json({ status: 'OK' }, { status: 202 });
  }

  private async next(): Promise<Response> {
    const pending = this.queue.shift() ?? (await this.nextEnqueued());
    if (!pending) return Response.json({ errorType: 'ServiceUnavailable' }, { status: 503 });
    return Response.json(pending.event, {
      headers: {
        'Lambda-Runtime-Aws-Request-Id': pending.requestId,
        'Lambda-Runtime-Deadline-Ms': String(Date.now() + 30_000),
        'Lambda-Runtime-Invoked-Function-Arn': 'arn:aws:lambda:us-east-1:000000000000:function:clothes-api',
        'Lambda-Runtime-Trace-Id': `Root=1-00000000-${pending.requestId}`,
      },
    });
  }

  private nextEnqueued(): Promise<Pending | undefined> {
    return new Promise((resolve) => {
      if (this.closing.signal.aborted) return resolve(undefined);
      this.waiters.push(resolve);
      this.closing.signal.addEventListener('abort', () => resolve(undefined), { once: true });
    });
  }
}
